"""Event endpoints: upcoming events for the pick'em game, plus a user's
per-event stats and their list of past events."""
import re
import time

import json

from fastapi import APIRouter, Depends, HTTPException
from redis import RedisError
from sqlalchemy import and_, func

from ..config import LEADERBOARD_TTL
from ..dependencies import DBDep, get_curr_user
from ..event_timing import EVENT_DURATION, event_phase, UPCOMING
from ..models import User, UFCEvent, UFCFight, Pick, NotableExtraction
from ..redis_client import redis_client
from ..stats import compute_user_stats, compute_leaderboard
from part_2.career import normalize_name, fighter_tag

router = APIRouter()



NOT_MINOR_CARD = ~func.coalesce(UFCEvent.event_link, "").ilike("%road-to-ufc%")


def upcoming_events(db, now: int) -> list[UFCEvent]:
    """Events the site shows as upcoming, soonest first. The ONE place that
    decides it — the events list, the next-event consensus and the Fighters
    page's next card all call this, so no page can show an event another
    hides.

    An event needs a live main event (the bout named in its title, not
    cancelled). Far-off placeholders — a "UFC Fight Night" with a few prelims
    announced and no headliner — and cards whose headliner fell out stay
    hidden until a scrape fills the main event in."""
    events = (
        db.query(UFCEvent)
        .filter(UFCEvent.date > now - EVENT_DURATION, NOT_MINOR_CARD)
        .order_by(UFCEvent.date)
        .all()
    )
    return [e for e in events if _main_fight(e) is not None]


@router.get("/api/events/upcoming")
def get_upcoming_events(db: DBDep):
    #front end call this
    now = int(time.time())
    events = upcoming_events(db, now)
    return {
        "events": [
            {
                "id": event.id,
                "title": event.title,
                "event_link": event.event_link,
                "date": event.date,
                "venue": event.venue,
                "poster": event.poster,
                "phase": event_phase(event.date, now),
                "fights": [
                    {
                        "id": fight.id,
                        "matchup": fight.matchup,
                        "fighter_a": fight.fighter_a,
                        "fighter_b": fight.fighter_b,
                        "odds_a": fight.odds_a,
                        "odds_b": fight.odds_b,
                        "img_a": fight.img_a,
                        "img_b": fight.img_b,
                        # null on any row not yet re-scraped — the UI renders
                        # nothing rather than a placeholder flag
                        "flag_a": fight.flag_a,
                        "flag_b": fight.flag_b,
                        "country_a": fight.country_a,
                        "country_b": fight.country_b,
                        "bout_order": fight.bout_order,
                        "card_section": fight.card_section,
                    }
                    # cancelled bouts stay in the table (upsert-by-matchup never
                    # deletes) but must not be offered as upcoming
                    for fight in event.fights
                    if fight.status != "cancelled"
                ],
            }
            for event in events
        ]
    }


def _ranked_ids(db) -> list[int]:
    """User ids in world-leaderboard order (same ranking as /api/leaderboard).
    The landing page asks on every visit, so the order is cached like the board."""
    key = "leaderboard:ranked_ids"
    if redis_client is not None:
        try:
            cached = redis_client.get(key)
            if cached is not None:
                return json.loads(cached)
        except RedisError:
            pass
    ids = [row["id"] for row in compute_leaderboard(db)]
    if redis_client is not None:
        try:
            redis_client.set(key, json.dumps(ids), ex=LEADERBOARD_TTL)
        except RedisError:
            pass
    return ids


@router.get("/api/me/intro")
def my_intro(db: DBDep, user: User = Depends(get_curr_user)):
    """Everything the landing page's ring-announcer intro needs, in one call:
    world rank + pick record (the announcer line) and the next card with how
    much of it this user has picked (the fight-week line)."""
    record = compute_user_stats(db, user.id)
    ranked = _ranked_ids(db)
    rank = ranked.index(user.id) + 1 if user.id in ranked else None

    now = int(time.time())
    nxt = None
    events = upcoming_events(db, now)
    if events:
        ev = events[0]
        live = [f for f in ev.fights if f.status != "cancelled"]
        fight_ids = {f.id for f in live}
        mine = {fid: picked for fid, picked in
                db.query(Pick.fight_id, Pick.picked)
                  .filter(Pick.user_id == user.id, Pick.fight_id.in_(fight_ids)).all()}
        winners = {f.id: f.winner for f in live if f.winner is not None}
        mine_settled = [fid for fid in mine if fid in winners]
        nxt = {
            "id": ev.id,
            "title": ev.title,
            "date": ev.date,
            "phase": event_phase(ev.date, now),
            "fights": len(live),
            "picked": len(mine),
            "settled": len(mine_settled),
            "correct": sum(1 for fid in mine_settled if mine[fid] == winners[fid]),
        }

    return {
        "rank": rank,
        "settled": record["fights_settled"],
        "correct": record["correct"],
        "next": nxt,
    }


@router.get("/api/users/{user_id}/stats")
def user_stats(user_id: int, db: DBDep, event_id: int | None = None):
    """
    Public: stats for a specific user, optionally filtered to a specific event.
    Returns settled picks, correct picks, and winrate
    """
    return compute_user_stats(db, user_id, event_id)


@router.get("/api/users/{user_id}/events")
def user_events(user_id: int, db: DBDep):
    """Every event this user has picks in — BOTH upcoming (their predictions,
    pre-results) and past (their track record). Each event carries an `upcoming`
    flag so the frontend can split them into two sections. Newest first."""
    now = int(time.time())
    user_event = (
        db.query(UFCEvent.id, UFCEvent.title, UFCEvent.date, UFCEvent.poster)
        .join(UFCFight, UFCFight.event_id == UFCEvent.id)
        .join(Pick, and_(Pick.fight_id == UFCFight.id, Pick.user_id == user_id))
        .distinct()
        .order_by(UFCEvent.date.desc())
        .all()
    )
    return {
        "events": [
            {
                "event_id": event.id,
                "title": event.title,
                "date": event.date,
                "poster": event.poster,
                # A running card is neither upcoming nor past, so `upcoming` is
                # false for the hours it is actually on. Consumers that only
                # care about "not finished" should read `phase` instead.
                "upcoming": event.date is not None and event_phase(event.date, now) == UPCOMING,
                "phase": event_phase(event.date, now),
            }
            for event in user_event
        ]
    }


@router.get("/api/users/{user_id}/events/{event_id}/card")
def user_event_card(user_id: int, event_id: int, db: DBDep):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    event = db.get(UFCEvent, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")

    
    pick_rows = (
        db.query(Pick.fight_id, Pick.picked, Pick.video_seconds)
        .join(UFCFight, UFCFight.id == Pick.fight_id)
        .filter(Pick.user_id == user_id, UFCFight.event_id == event_id)
        .all()
    )
    picked_by_fight = {r.fight_id: r.picked for r in pick_rows}
    seconds_by_fight = {r.fight_id: r.video_seconds for r in pick_rows}

    # the whole card, in id order, each annotated with this user's pick
    fights = (
        db.query(UFCFight)
        .filter(UFCFight.event_id == event_id)
        .order_by(UFCFight.id)
        .all()
    )
    fight_rows = []
    for f in fights:
        picked = picked_by_fight.get(f.id)
        settled = f.winner is not None
        fight_rows.append({
            "id": f.id,
            "matchup": f.matchup,
            "fighter_a": f.fighter_a,
            "fighter_b": f.fighter_b,
            "img_a": f.img_a,
            "img_b": f.img_b,
            "odds_a": f.odds_a,
            "odds_b": f.odds_b,
            "picked": picked,
            "video_seconds": seconds_by_fight.get(f.id),   # pundit picks: where they call it
            "winner": f.winner,
            "settled": settled,
            # correct is only meaningful once settled AND they made a pick
            "correct": (settled and picked == f.winner) if picked else None,
        })

    stats = compute_user_stats(db, user_id, event_id)   # picks_made/settled/correct/winrate

    extraction = (
        db.query(NotableExtraction)
        .filter_by(user_id=user_id, event_id=event_id)
        .first()
    )
    source_video = None
    if extraction:
        source_video = {
            "video_id": extraction.video_id,
            "url": f"https://www.youtube.com/watch?v={extraction.video_id}",
        }

    return {
        "user": {
            "id": target.id,
            "username": target.username,
            "avatar_url": target.avatar_url,
            "have_youtube": target.youtube_channel_id is not None,
            "youtube_channel_id": target.youtube_channel_id,
        },
        "event": {
            "id": event.id,
            "title": event.title,
            "date": event.date,
            "venue": event.venue,
            "poster": event.poster,
        },
        "source_video": source_video,
        "summary": {
            "picks_made": stats["picks_made"],
            "fights_settled": stats["fights_settled"],
            "correct": stats["correct"],
            "winrate": stats["winrate"],
        },
        "fights": fight_rows,
    }


def _main_fight(event) -> UFCFight | None:
    """The main-event fight """
    removed_vs = re.sub(r"\bvs\.?\b", " ", event.title or "", flags=re.IGNORECASE)
    title_tokens = {name for name in normalize_name(removed_vs).split() if len(name) >= 2}
    if not title_tokens: # no headliners return none
        return None
    for fight in event.fights:
        if fight.status == "cancelled":    # a cancelled headliner is no main event
            continue
        names = set(normalize_name(fight.fighter_a).split()) | set(normalize_name(fight.fighter_b).split())
        if title_tokens <= names:          # every headliner token appears in this bout
            return fight
    return None


@router.get("/api/consensus/next")
def next_event_consensus(db: DBDep):
    """Public: notable-pundit consensus for the NEXT event's MAIN EVENT. Aggregates
    the notable users' picks for that one fight into a vote split, with the count of
    how many of the tracked pundits have weighed in so far (fills through fight week)."""
    now = int(time.time())
    events = upcoming_events(db, now)
    if not events:
        return {"event": None, "fight": None, "consensus": None}
    event = events[0]
    fight = _main_fight(event)          # never None: upcoming_events requires one
    event_out = {"id": event.id, "title": event.title, "date": event.date, "poster": event.poster}

    # roster = notable pundits we actually track (have a linked channel)
    roster = (
        db.query(User)
        .filter(User.is_notable.is_(True), User.youtube_channel_id.isnot(None))
        .count()
    )
    # their picks on this one fight
    picks = (
        db.query(Pick.picked, User.username, User.avatar_url)
        .join(User, User.id == Pick.user_id)
        .filter(
            Pick.fight_id == fight.id,
            User.is_notable.is_(True),
            User.youtube_channel_id.isnot(None),
        )
        .all()
    )

    a_norm, b_norm = normalize_name(fight.fighter_a), normalize_name(fight.fighter_b)
    a_votes = b_votes = 0
    voters = []
    for picked, username, avatar_url in picks:
        pn = normalize_name(picked)
        side = fight.fighter_a if pn == a_norm else fight.fighter_b if pn == b_norm else None
        if side is None:
            continue                        # a pick that isn't either corner (shouldn't happen)
        if side == fight.fighter_a:
            a_votes += 1
        else:
            b_votes += 1
        voters.append({"username": username, "avatar_url": avatar_url, "picked": side})

    voted = a_votes + b_votes
    lean = None
    if a_votes > b_votes:
        lean = fight.fighter_a
    elif b_votes > a_votes:
        lean = fight.fighter_b

    return {
        "event": event_out,
        "fight": {
            "id": fight.id,
            "fighter_a": fight.fighter_a,
            "fighter_b": fight.fighter_b,
            "img_a": fight.img_a,
            "img_b": fight.img_b,
            "odds_a": fight.odds_a,
            "odds_b": fight.odds_b,
        },
        "consensus": {
            "roster": roster,              
            "voted": voted,                 
            "a_votes": a_votes,
            "b_votes": b_votes,
            "a_pct": round(a_votes / voted * 100) if voted else 0,
            "b_pct": round(b_votes / voted * 100) if voted else 0,
            "lean": lean,                   # majority pick, null on tie / no votes
            "voters": voters,               # who picked whom (for avatars)
        },
    }


@router.get("/api/events/{event_id}/pundit-picks")
def event_pundit_picks(event_id: int, db: DBDep):
    """Every tracked pundit's pick for every fight on one card.

    Revealed only once picks are LOCKED for this event. Before that, handing out
    the consensus would let anyone copy it, and hiding it in the frontend hides
    nothing — this endpoint is public, so the gate belongs here.

    `roster` is how many pundits we track, so the UI can say "3 of 5" rather
    than implying a fight with two picks had only two opinions. Coverage is
    genuinely patchy: a pundit with no video for a card contributes nothing.
    """
    event = db.get(UFCEvent, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")

    # pundits we actually track, must have linked channel and is notable
    roster = (
        db.query(User)
        .filter(User.is_notable.is_(True), User.youtube_channel_id.isnot(None))
        .count()
    )

    phase = event_phase(event.date, int(time.time()))
    if phase == UPCOMING:
        return {"event_id": event.id, "phase": phase, "revealed": False,
                "roster": roster, "picks": {}} # do not reveal picks yet

    # the source video each pundit's picks came from, so a pick is verifiable —
    # these are LLM-extracted from speech and will occasionally be wrong, and we
    # are attributing them to a named real person
    videos = dict(
        db.query(NotableExtraction.user_id, NotableExtraction.video_id)
        .filter(NotableExtraction.event_id == event.id)
        .all()
    )

    pundit_picks = (
        db.query(Pick.picked, UFCFight.id, UFCFight.fighter_a, UFCFight.fighter_b,
                 User.id, User.username, User.avatar_url)
        .join(UFCFight, UFCFight.id == Pick.fight_id)
        .join(User, User.id == Pick.user_id)
        .filter(
            UFCFight.event_id == event.id,
            User.is_notable.is_(True),
            User.youtube_channel_id.isnot(None),
        )
        .all()
    )

    picks: dict[int, dict] = {}
    for picked, fight_id, fighter_a, fighter_b, user_id, username, avatar_url in pundit_picks:
        picked_name = normalize_name(picked)
        if picked_name == normalize_name(fighter_a):
            side = fighter_a
        elif picked_name == normalize_name(fighter_b):
            side = fighter_b
        else:
            continue          # a name matching neither corner — drop it silently
        slot = picks.setdefault(fight_id, {"a_votes": 0, "b_votes": 0, "voters": []})
        if side == fighter_a:
            slot["a_votes"] += 1
        else:
            slot["b_votes"] += 1
        vid = videos.get(user_id)
        slot["voters"].append({
            "username": username,
            "avatar_url": avatar_url,
            "picked": side,
            "video_id": vid,
            "video_url": f"https://www.youtube.com/watch?v={vid}" if vid else None,
        })

    return {
        "event_id": event.id,
        "phase": phase,
        "revealed": True,
        "roster": roster,
        # keys are stringified: JSON object keys are always strings, and being
        # explicit here stops the frontend guessing at the type
        "picks": {str(fight_id): picks for fight_id, picks in picks.items()},
    }


@router.get("/api/events/{event_id}/fighter-tags")
def get_fighter_tags(event_id: int, db: DBDep):
    """Form/quality numbers for every fighter on a card.

    Its own endpoint rather than part of /api/events/upcoming so the card paints
    immediately and the tags fill in a moment later — the same split already
    used for pundit picks. It also means a miss in the career data degrades to
    "no badge" instead of holding up the whole page.

    Costs nothing per request after the first: fighter_tag memoizes on the
    normalized name, and the CSVs it derives from only change when a data
    refresh restarts the process, which clears the memo with them.

    now with a chnage to recent strength of oppponenet instead of overall
    """
    event = db.get(UFCEvent, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")

    tags = {}
    for fight in event.fights:
        for name in (fight.fighter_a, fight.fighter_b):
            # Keyed by the name as the card spells it, so the frontend can look
            # up by the same string it already renders.
            if name and name not in tags:
                # None for anyone missing from the career data — debutants and
                # short-notice replacements. The client renders no badges rather
                # than zeros, which would read as the worst fighter on the card.
                tags[name] = fighter_tag(name)

    return {"event_id": event.id, "tags": tags}


# Event posters, served from our own domain. The share-picks image draws the
# poster on a canvas, and a browser refuses to export a canvas that holds
# another site's image, so ufc.com's URL can't be used directly.
#
# Only ever fetches the poster URL we scraped for that event, from ufc.com,
# so this can't be turned into an open proxy for arbitrary URLs.
_POSTER_CACHE: dict[str, tuple[bytes, str]] = {}
_POSTER_CACHE_MAX = 40
_POSTER_MAX_BYTES = 3_000_000


@router.get("/api/events/{event_id}/poster")
def event_poster(event_id: int, db: DBDep):
    import requests
    from urllib.parse import urlparse
    from fastapi.responses import Response

    event = db.get(UFCEvent, event_id)
    url = event.poster if event else None
    if not url:
        raise HTTPException(status_code=404, detail="No poster")
    host = (urlparse(url).hostname or "").lower()
    if urlparse(url).scheme != "https" or not (host == "ufc.com" or host.endswith(".ufc.com")):
        raise HTTPException(status_code=404, detail="No poster")

    hit = _POSTER_CACHE.get(url)
    if hit is None:
        try:
            r = requests.get(url, timeout=10, headers={"User-Agent": "Mozilla/5.0"})
        except requests.RequestException:
            raise HTTPException(status_code=502, detail="Poster unavailable")
        ctype = r.headers.get("Content-Type", "").split(";")[0]
        if r.status_code != 200 or not ctype.startswith("image/") or len(r.content) > _POSTER_MAX_BYTES:
            raise HTTPException(status_code=502, detail="Poster unavailable")
        if len(_POSTER_CACHE) >= _POSTER_CACHE_MAX:
            _POSTER_CACHE.pop(next(iter(_POSTER_CACHE)))
        hit = _POSTER_CACHE[url] = (r.content, ctype)

    body, ctype = hit
    return Response(content=body, media_type=ctype, headers={"Cache-Control": "public, max-age=86400"})
