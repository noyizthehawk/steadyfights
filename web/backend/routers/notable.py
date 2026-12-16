"""Public notable-users endpoint: the curated showcase list with each user's
overall pick accuracy. Admin add/remove/flag lives in routers/admin.py."""
from fastapi import APIRouter
from sqlalchemy import select

from ..dependencies import DBDep
from ..models import User
from ..stats import compute_user_stats

router = APIRouter()


@router.get("/api/notable")
def list_notable(db: DBDep):
    """All notable users, sorted by winrate."""
    users = db.execute(select(User).where(User.is_notable.is_(True))).scalars().all()

    result = []
    for u in users:
        stats = compute_user_stats(db, u.id)   # event_id=None -> overall
        result.append({
            "id": u.id,
            "username": u.username,
            "avatar_url": u.avatar_url,
            "winrate": stats["winrate"],              # % over settled picks, or None
            "fights_settled": stats["fights_settled"],
            "picks_made": stats["picks_made"],
            "have_youtube": u.youtube_channel_id is not None,
            "youtube_channel_id": u.youtube_channel_id,
        })

    # highest win% first; None (no settled picks) last
    result.sort(key=lambda r: (r["winrate"] is not None, r["winrate"] or 0), reverse=True)
    return {"notable": result}


# ---------------------------------------------------------------------------
# Pundit pages: a league table of the notable pundits and a profile per pundit
# (every card they predicted, the video, each pick with a ✓/✗ and, where the
# extraction kept it, the moment in the video they made the call).
# ---------------------------------------------------------------------------
from fastapi import HTTPException

from ..models import Pick, UFCFight, UFCEvent, NotableExtraction
from ..stats import PRIOR_PICKS, PRIOR_RATE


def _pundit_cards(db, user_id: int) -> list[dict]:
    """Every event this pundit picked, newest first, each with its picks."""
    rows = (
        db.query(Pick, UFCFight, UFCEvent)
        .join(UFCFight, UFCFight.id == Pick.fight_id)
        .join(UFCEvent, UFCEvent.id == UFCFight.event_id)
        .filter(Pick.user_id == user_id)
        .order_by(UFCEvent.date.desc(), UFCFight.id)
        .all()
    )
    videos = dict(
        db.query(NotableExtraction.event_id, NotableExtraction.video_id)
        .filter(NotableExtraction.user_id == user_id)
        .all()
    )
    cards: dict[int, dict] = {}
    for pick, fight, event in rows:
        card = cards.setdefault(event.id, {
            "event_id": event.id,
            "title": event.title,
            "date": event.date,
            "poster": event.poster,
            "video_id": videos.get(event.id),
            "picks": [],
            "correct": 0,
            "settled": 0,
        })
        settled = fight.winner is not None
        correct = settled and pick.picked == fight.winner
        card["settled"] += settled
        card["correct"] += correct
        card["picks"].append({
            "fight_id": fight.id,
            "fighter_a": fight.fighter_a,
            "fighter_b": fight.fighter_b,
            "picked": pick.picked,
            "winner": fight.winner,
            "settled": settled,
            "correct": correct if settled else None,
            "video_seconds": pick.video_seconds,
        })
    return list(cards.values())


def _summary(cards: list[dict]) -> dict:
    """Record, win rate and current streak (newest settled picks first)."""
    correct = sum(c["correct"] for c in cards)
    settled = sum(c["settled"] for c in cards)
    results = [p["correct"] for c in cards for p in reversed(c["picks"]) if p["settled"]]
    streak = 0
    if results:
        first = results[0]
        for r in results:
            if r != first:
                break
            streak += 1
        streak = streak if first else -streak    # +3 = three right, -2 = two wrong
    last = next((c for c in cards if c["settled"]), None)
    return {
        "correct": correct,
        "settled": settled,
        "winrate": round(correct / settled * 100, 1) if settled else None,
        # same small-sample adjustment as the worldwide leaderboard
        "score": (correct + PRIOR_PICKS * PRIOR_RATE) / (settled + PRIOR_PICKS),
        "streak": streak,
        "cards": len(cards),
        "last_card": {"title": last["title"], "correct": last["correct"], "settled": last["settled"]} if last else None,
    }


def _pundit_user(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "avatar_url": u.avatar_url,
        "youtube_channel_id": u.youtube_channel_id,
    }


@router.get("/api/pundits")
def pundit_table(db: DBDep):
    """The pundit league table, best record first (small samples adjusted)."""
    users = db.execute(select(User).where(User.is_notable.is_(True))).scalars().all()
    rows = [{**_pundit_user(u), **_summary(_pundit_cards(db, u.id))} for u in users]
    rows.sort(key=lambda r: (r["score"], r["settled"]), reverse=True)
    return {
        "pundits": rows,
        "recent_videos": _recent_videos(db),
        **_consensus(db),
    }


import time

RECENT_VIDEOS = 12


def _recent_videos(db) -> list[dict]:
    """The newest prediction videos we read picks from, newest card first,
    each with the pundit and how that card went for them."""
    rows = (
        db.query(NotableExtraction, User, UFCEvent)
        .join(User, User.id == NotableExtraction.user_id)
        .join(UFCEvent, UFCEvent.id == NotableExtraction.event_id)
        .filter(User.is_notable.is_(True))
        .order_by(UFCEvent.date.desc(), NotableExtraction.created_at.desc())
        .limit(RECENT_VIDEOS)
        .all()
    )
    out = []
    for ext, u, event in rows:
        picks = (
            db.query(Pick.picked, UFCFight.winner)
            .join(UFCFight, UFCFight.id == Pick.fight_id)
            .filter(Pick.user_id == u.id, UFCFight.event_id == event.id)
            .all()
        )
        settled = [(p, w) for p, w in picks if w is not None]
        out.append({
            "video_id": ext.video_id,
            "pundit_id": u.id,
            "username": u.username,
            "avatar_url": u.avatar_url,
            "event_title": event.title,
            "date": event.date,
            "picks": len(picks),
            "settled": len(settled),
            "correct": sum(p == w for p, w in settled),
        })
    return out


def _consensus(db) -> dict:
    """What the pundits say together: how often the majority and unanimous
    calls land, the latest fights where the crowd of pundits got burned, and
    the split on every fight of the next card they've picked."""
    rows = (
        db.query(Pick.picked, UFCFight, UFCEvent)
        .join(UFCFight, UFCFight.id == Pick.fight_id)
        .join(UFCEvent, UFCEvent.id == UFCFight.event_id)
        .join(User, User.id == Pick.user_id)
        .filter(User.is_notable.is_(True))
        .all()
    )
    fights: dict[int, dict] = {}
    for picked, fight, event in rows:
        f = fights.setdefault(fight.id, {"fight": fight, "event": event, "votes": {}})
        f["votes"][picked] = f["votes"].get(picked, 0) + 1

    pooled_right = pooled = 0
    maj_right = maj = 0
    unan_right = unan = 0
    burned = []
    for f in fights.values():
        fight, votes = f["fight"], f["votes"]
        if fight.winner is None:
            continue
        total = sum(votes.values())
        pooled += total
        pooled_right += votes.get(fight.winner, 0)
        if total < 2:
            continue
        top, n = max(votes.items(), key=lambda kv: kv[1])
        if n * 2 <= total:            # an even split has no majority
            continue
        maj += 1
        maj_right += top == fight.winner
        if n == total:
            unan += 1
            unan_right += top == fight.winner
        if top != fight.winner:
            burned.append({
                "fight_id": fight.id,
                "event_title": f["event"].title,
                "date": f["event"].date,
                "winner": fight.winner,
                "picked": top,
                "for": n,
                "total": total,
            })
    burned.sort(key=lambda b: (b["for"] / b["total"], b["date"] or 0), reverse=True)

    pct = lambda a, b: round(100 * a / b, 1) if b else None
    return {
        "consensus": {
            "pooled_rate": pct(pooled_right, pooled), "pooled": pooled,
            "majority_rate": pct(maj_right, maj), "majority": maj,
            "unanimous_rate": pct(unan_right, unan), "unanimous": unan,
        },
        "burned": burned[:4],
        "next_card": _next_card(fights),
    }


def _next_card(fights: dict[int, dict]) -> dict | None:
    """The soonest unfought card the pundits have picked, with the split on
    each fight (main event first, as the card is stored)."""
    # still to come (a day's grace so fight night itself counts); an old card
    # that was never settled isn't "next"
    soon = time.time() - 86400
    upcoming = [f for f in fights.values()
                if f["fight"].winner is None and (f["event"].date or 0) >= soon]
    if not upcoming:
        return None
    event = min((f["event"] for f in upcoming), key=lambda e: e.date or 0)
    rows = sorted((f for f in upcoming if f["event"].id == event.id), key=lambda f: f["fight"].id)
    return {
        "event_title": event.title,
        "date": event.date,
        "fights": [{
            "fight_id": f["fight"].id,
            "fighter_a": f["fight"].fighter_a,
            "fighter_b": f["fight"].fighter_b,
            "a": f["votes"].get(f["fight"].fighter_a, 0),
            "b": f["votes"].get(f["fight"].fighter_b, 0),
        } for f in rows],
    }


@router.get("/api/pundits/{user_id}")
def pundit_profile(user_id: int, db: DBDep):
    u = db.get(User, user_id)
    if u is None or not u.is_notable:
        raise HTTPException(status_code=404, detail="Pundit not found")
    cards = _pundit_cards(db, u.id)
    return {**_pundit_user(u), **_summary(cards), "cards_detail": cards}
