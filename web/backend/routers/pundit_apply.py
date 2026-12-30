"""YouTubers applying to become pundits.

1. A logged-in user names their channel and gets a short code.
2. They put the code in the channel's description and hit verify; reading the
   description through the YouTube API proves the channel is theirs.
3. An admin approves or rejects. Approving makes the account a pundit, and if
   we were already tracking that channel under a placeholder account (one the
   admin endpoint created), the placeholder's graded picks and videos move
   over, so the YouTuber claims their existing record instead of starting over.
"""
import logging
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import youtube
from ..config import ADMIN_EMAIL
from ..dependencies import DBDep, get_curr_user, rate_limit_user, verify_admin_token
from ..email_sender import (
    pundit_application_email, pundit_approved_email, send_email,
)
from ..models import NotableExtraction, Pick, PunditApplication, User

log = logging.getLogger(__name__)
router = APIRouter()

PLACEHOLDER_DOMAIN = "@notable.steadyfights.local"   # accounts the admin endpoint made


def _is_placeholder(u: User) -> bool:
    return (u.email or "").endswith(PLACEHOLDER_DOMAIN)


def _out(app: PunditApplication | None) -> dict | None:
    if app is None:
        return None
    return {
        "id": app.id,
        "channel_id": app.channel_id,
        "channel_title": app.channel_title,
        "code": app.code,
        "status": app.status,
    }


def _owner_conflict(db, channel_id: str, user: User) -> bool:
    """Is this channel already a pundit on someone else's real account?"""
    owner = db.query(User).filter(User.youtube_channel_id == channel_id, User.is_notable.is_(True)).first()
    return owner is not None and owner.id != user.id and not _is_placeholder(owner)


class ApplyRequest(BaseModel):
    channel: str   # a link, an @handle or a channel id


@router.get("/api/pundit-application")
def my_application(db: DBDep, user: User = Depends(get_curr_user)):
    app = db.query(PunditApplication).filter(PunditApplication.user_id == user.id).first()
    return {"application": _out(app), "is_pundit": bool(user.is_notable)}


@router.post("/api/pundit-application",
             dependencies=[Depends(rate_limit_user("pundit_apply", 10, 3600))])
def apply(req: ApplyRequest, db: DBDep, user: User = Depends(get_curr_user)):
    if user.is_notable:
        raise HTTPException(status_code=400, detail="You're already a pundit.")
    channel_id = youtube.channel_id_from_input(req.channel)
    channel = youtube.fetch_channel(channel_id) if channel_id else None
    if channel is None:
        raise HTTPException(status_code=400, detail="We couldn't find that channel. Paste its link or @handle.")
    if _owner_conflict(db, channel_id, user):
        raise HTTPException(status_code=409, detail="That channel already has a pundit page.")

    app = db.query(PunditApplication).filter(PunditApplication.user_id == user.id).first()
    if app and app.status == "pending":
        raise HTTPException(status_code=400, detail="Your application is already waiting for review.")
    if app is None:
        app = PunditApplication(user_id=user.id)
        db.add(app)
    # a fresh code each time the channel changes, so an old one can't be reused
    if app.channel_id != channel_id or not app.code:
        app.code = "SF-" + secrets.token_hex(3).upper()
    app.channel_id = channel_id
    app.channel_title = channel["title"]
    app.status = "unverified"
    app.verified_at = app.decided_at = None
    db.commit()
    return {"application": _out(app)}


@router.post("/api/pundit-application/verify",
             dependencies=[Depends(rate_limit_user("pundit_verify", 20, 3600))])
async def verify(db: DBDep, user: User = Depends(get_curr_user)):
    app = db.query(PunditApplication).filter(PunditApplication.user_id == user.id).first()
    if app is None:
        raise HTTPException(status_code=404, detail="Start by telling us your channel.")
    if app.status != "unverified":
        return {"application": _out(app)}
    channel = youtube.fetch_channel(app.channel_id)
    if channel is None:
        raise HTTPException(status_code=502, detail="YouTube didn't answer. Try again in a minute.")
    if app.code not in channel["description"]:
        raise HTTPException(
            status_code=400,
            detail=f"We can't see {app.code} in your channel description yet. It can take a minute after you save.",
        )
    app.status = "pending"
    app.verified_at = datetime.now(timezone.utc)
    db.commit()
    if ADMIN_EMAIL:
        try:
            subject, html = pundit_application_email(user.username, app.channel_title or app.channel_id)
            await send_email(ADMIN_EMAIL, subject, html)
        except Exception:
            log.exception("could not email the admin about a pundit application")
    return {"application": _out(app)}


# ---- admin --------------------------------------------------------------

@router.get("/api/admin/pundit-applications", dependencies=[Depends(verify_admin_token)])
def list_applications(db: DBDep, status: str = "pending"):
    rows = (
        db.query(PunditApplication, User)
        .join(User, User.id == PunditApplication.user_id)
        .filter(PunditApplication.status == status)
        .order_by(PunditApplication.verified_at.desc(), PunditApplication.created_at.desc())
        .all()
    )
    out = []
    for app, u in rows:
        ch = youtube.fetch_channel(app.channel_id) or {}
        claims = db.query(User).filter(
            User.youtube_channel_id == app.channel_id, User.is_notable.is_(True), User.id != u.id
        ).first()
        out.append({
            **_out(app),
            "user_id": u.id,
            "username": u.username,
            "avatar": ch.get("avatar"),
            "subscribers": ch.get("subscribers"),
            "videos": ch.get("videos"),
            "claims_pundit": claims.username if claims and _is_placeholder(claims) else None,
        })
    return {"applications": out}


def _move_record(db, placeholder: User, user: User) -> int:
    """Hand a placeholder pundit's graded picks and videos to the real account.
    Where the user already has their own pick on a fight, theirs stays."""
    own = {fid for (fid,) in db.query(Pick.fight_id).filter(Pick.user_id == user.id)}
    moved = 0
    for pick in db.query(Pick).filter(Pick.user_id == placeholder.id).all():
        if pick.fight_id in own:
            db.delete(pick)
        else:
            pick.user_id = user.id
            moved += 1
    own_events = {eid for (eid,) in db.query(NotableExtraction.event_id).filter(NotableExtraction.user_id == user.id)}
    for ext in db.query(NotableExtraction).filter(NotableExtraction.user_id == placeholder.id).all():
        if ext.event_id in own_events:
            db.delete(ext)
        else:
            ext.user_id = user.id
    placeholder.is_notable = False
    placeholder.youtube_channel_id = None
    return moved


@router.post("/api/admin/pundit-applications/{app_id}/approve", dependencies=[Depends(verify_admin_token)])
async def approve(app_id: int, db: DBDep):
    app = db.get(PunditApplication, app_id)
    if app is None or app.status != "pending":
        raise HTTPException(status_code=404, detail="No pending application with that id")
    user = db.get(User, app.user_id)
    if _owner_conflict(db, app.channel_id, user):
        raise HTTPException(status_code=409, detail="That channel already belongs to another pundit account")

    moved = 0
    placeholder = db.query(User).filter(
        User.youtube_channel_id == app.channel_id, User.is_notable.is_(True), User.id != user.id
    ).first()
    if placeholder is not None:
        moved = _move_record(db, placeholder, user)

    user.is_notable = True
    user.youtube_channel_id = app.channel_id
    avatar = youtube.fetch_channel_avatar(app.channel_id)
    if avatar and not user.avatar_url:
        user.avatar_url = avatar
    app.status = "approved"
    app.decided_at = datetime.now(timezone.utc)
    db.commit()
    try:
        subject, html = pundit_approved_email(user.username, user.id)
        await send_email(user.email, subject, html)
    except Exception:
        log.exception("could not email the approved pundit")
    return {"approved": user.username, "picks_moved": moved}


@router.post("/api/admin/pundit-applications/{app_id}/reject", dependencies=[Depends(verify_admin_token)])
def reject(app_id: int, db: DBDep):
    app = db.get(PunditApplication, app_id)
    if app is None or app.status != "pending":
        raise HTTPException(status_code=404, detail="No pending application with that id")
    app.status = "rejected"
    app.decided_at = datetime.now(timezone.utc)
    db.commit()
    return {"rejected": app.id}
