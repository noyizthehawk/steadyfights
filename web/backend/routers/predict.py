"""Fighter + prediction endpoints: list fighters, career summaries, top careers,
and the head-to-head prediction itself."""
import hashlib
import json
import math
import time

from fastapi import APIRouter, Depends, HTTPException
from redis import RedisError
from sqlalchemy import or_

from ..dependencies import get_curr_user, DBDep, rate_limit_user
from ..models import User, UFCFight, UFCEvent
from ..redis_client import redis_client
from ..schemas import PredictRequest, DreamRequest, BoutAskRequest
from .events import upcoming_events
from part_2 import Prediction_model as model
from part_2 import career
from .. import bout_qa, fighter_bio, headshots
from part_2.career import normalize_name

router = APIRouter()


def _fighter_image(db, name: str):
    target = normalize_name(name)
    fights = (
        db.query(UFCFight)
        .join(UFCEvent, UFCFight.event_id == UFCEvent.id)
        .filter(or_(UFCFight.img_a.isnot(None), UFCFight.img_b.isnot(None)))
        .order_by(UFCEvent.date.desc())
        .all()
    )
    for f in fights:
        if f.img_a and f.fighter_a and normalize_name(f.fighter_a) == target:
            return f.img_a
        if f.img_b and f.fighter_b and normalize_name(f.fighter_b) == target:
            return f.img_b
    return None


# Every tale-of-the-tape stat competes for a card's one "best metric" bar.
# Each is ranked as a percentile against its own spread across the roster
# (career.stat_percentile, flipped where lower is better), so the winner is
# the thing this fighter is best at RELATIVE TO OTHER FIGHTERS — not whichever
# stat happens to run on bigger raw numbers (takedown defence always did).
_BEST_METRIC = {
    # key: (label, how to print the real figure)
    "str_acc": ("Striking accuracy", "{:.0f}%"),
    "str_def": ("Striking defence", "{:.0f}%"),
    "td_acc": ("Takedown accuracy", "{:.0f}%"),
    "td_def": ("Takedown defence", "{:.0f}%"),
    "slpm": ("Strikes landed / min", "{:.1f}"),
    "sapm": ("Strikes absorbed / min", "{:.1f}"),
    "td_avg": ("Takedowns / 15 min", "{:.1f}"),
    "sub_avg": ("Sub attempts / 15 min", "{:.1f}"),
}
# Below this many UFC fights the grappling stats are mostly noise: never being
# taken down in three fights reads as 100% defence, and one submission attempt
# in a short fight reads as an elite rate. Striking stats accumulate per minute
# and steady up much faster, so they stay eligible.
_GRAPPLING = {"td_acc", "td_def", "td_avg", "sub_avg"}
_GRAPPLING_MIN_FIGHTS = 5

TOP_CAREERS_SHOWN = 30   # the page shows one row and expands to all of these

# The fun lists under the GOATs, in page order. The numbers come from
# career.leaderboards(); the words live here. `label` heads each card's bar.
LEADERBOARDS = [
    {"key": "in_form", "title": "In form", "label": "Form",
     "meta": "best form over the last 3 fights, latest counts most"},
    {"key": "gauntlet", "title": "The gauntlet", "label": "Opposition, last 5",
     "meta": "toughest last 5 opponents"},
    {"key": "leg_kicks", "title": "Leg kickers", "label": "Leg strikes thrown / min",
     "meta": "most leg strikes thrown per minute"},
    {"key": "clinch", "title": "Clinch merchants", "label": "Clinch strikes / 15 min",
     "meta": "most strikes landed in the clinch"},
    {"key": "tallest", "title": "Tallest", "label": "Height",
     "meta": "the biggest frames in the UFC"},
]


def _best_metric(name: str, total_fights: int) -> dict | None:
    """The stat this fighter is best at RELATIVE TO THE ROSTER, chosen by
    percentile: every stat's percentiles are spread evenly by definition, so
    none starts ahead (on the bar's own scale, a typical absorbed rate already
    sits at ~63/100 and would win too often)."""
    stats = career.get_fighter_stats(name) or {}
    candidates = []
    for key in _BEST_METRIC:
        value = stats.get(key)
        if value is None or (key in _GRAPPLING and total_fights < _GRAPPLING_MIN_FIGHTS):
            continue
        candidates.append((career.stat_percentile(key, float(value)), key, value))
    if not candidates:
        return None
    percentile, key, value = max(candidates)
    label, fmt = _BEST_METRIC[key]
    return {
        "key": key,
        "label": label,
        # the card draws the bar from `value` with the profile's own scaler
        # (lib/statScale), so fill and colour match the tale of the tape
        "value": float(value),
        "display": fmt.format(value),
        # "Top 4%" = better than 96% of fighters with 5+ UFC fights. Rounded
        # UP and floored at 1, so the very best read "Top 1%", never "Top 0%".
        "percentile": round(percentile, 1),
        "top_pct": max(1, math.ceil(100 - percentile)),
    }


def _fighter_card(name: str, pictures: dict) -> dict:
    """One fighter card. Debutants have no career data: their card keeps the
    name and picture with null numbers, which the UI renders as "UFC debut"
    rather than as zeros."""
    tag = career.fighter_tag(name)
    pic = pictures.get(normalize_name(name), {})
    base = {
        "name": name,
        "image_url": pic.get("image_url"),
        "image_credit": pic.get("credit"),
        # flags only exist for fighters on a scraped event card; legends: null
        "flag_url": pic.get("flag_url"),
        "country": pic.get("country"),
    }
    if tag is None:
        return {**base, "career_score": None, "record": None, "division": None,
                "overall_perf": None, "overall_opp": None, "recent_perf": None,
                "best_metric": None}
    return {
        **base,
        "career_score": tag["career_score"],
        "record": tag["record"],
        "division": tag["division"],
        "overall_perf": tag["overall_perf"],
        "overall_opp": tag["overall_opp"],
        "recent_perf": tag["recent_form"],       # same last-3 figure as the profile's recent ring
        "best_metric": _best_metric(name, tag["total_fights"]),
    }


def _card_fighters(event) -> list[str]:
    """Everyone on the card once, in bout order (main event first).

    The card churns all fight week: a withdrawal leaves the old bout in the
    table as "cancelled" (upserts never delete) next to the rebooked one, so a
    fighter can sit in two rows. Cancelled bouts are skipped, and if a fighter
    is still in two live bouts, only their NEWEST booking (highest id — the
    latest scrape to add it) counts."""
    live = [fight for fight in event.fights if fight.status != "cancelled"]
    newest = {}                                  # name_norm -> fight id
    for fight in sorted(live, key=lambda fight: fight.id, reverse=True):
        for name in (fight.fighter_a, fight.fighter_b):
            if name:
                newest.setdefault(normalize_name(name), fight.id)

    names, seen = [], set()
    for fight in live:                           # relationship order = bout order
        for name in (fight.fighter_a, fight.fighter_b):
            norm = normalize_name(name) if name else None
            if norm and newest[norm] == fight.id and norm not in seen:
                seen.add(norm)
                names.append(name)
    return names


@router.get("/api/totw")
def team_of_the_week(db: DBDep):
    """Team of the Week for the homepage: the newest week's top performances
    (career.team_of_the_week) plus each fighter's headshot and flag."""
    totw = career.team_of_the_week()
    if not totw:
        return {"totw": None}
    pictures = headshots.lookup(db, [p["fighter"] for p in totw["team"]])
    team = []
    for p in totw["team"]:
        pic = pictures.get(normalize_name(p["fighter"]), {})
        team.append({**p, "image_url": pic.get("image_url"), "flag_url": pic.get("flag_url"),
                     "country": pic.get("country")})
    return {"totw": {**totw, "team": team}}


@router.get("/api/fighters/browse")
def browse_fighters(db: DBDep):
    """The Fighters page's sections: everyone on the next card (in bout order)
    and the top careers. Pictures come from headshots.lookup, which only reads
    the database — the slow ufc.com / Commons fetching happens in the backfill
    script, never here."""
    # the same "next event" the events pages show
    upcoming = upcoming_events(db, int(time.time()))
    event = upcoming[0] if upcoming else None
    card_names = _card_fighters(event) if event else []
    top_names = [r["fighter"] for r in career.top_careers(n=TOP_CAREERS_SHOWN)]
    boards = career.leaderboards()
    board_names = [row["fighter"] for b in LEADERBOARDS for row in boards[b["key"]]]

    # one batch for every section
    pictures = headshots.lookup(db, card_names + top_names + board_names)
    return {
        "next_card": {
            "event": {"id": event.id, "title": event.title, "date": event.date,
                      "event_link": event.event_link},
            # the whole card in bout order; the page shows one row of it until
            # the user expands it
            "fighters": [_fighter_card(n, pictures) for n in card_names],
        } if event else None,
        "top_careers": [_fighter_card(n, pictures) for n in top_names],
        "leaderboards": [
            {**{k: b[k] for k in ("key", "title", "meta")},
             # each card carries the list's own stat (`highlight`), which the
             # card shows in place of the fighter's general best stat
             "fighters": [{**_fighter_card(row["fighter"], pictures),
                           "highlight": {"label": b["label"], **{k: row[k] for k in
                                         ("value", "display", "fill", "note")}}}
                          for row in boards[b["key"]]]}
            for b in LEADERBOARDS
        ],
    }


@router.get("/api/bout-brain/record")
def bout_brain_record():
    """Public: Bout Brain's record on past fights it never trained on (the
    temporal hold-out), for the Bout Brain page. Built once per training run."""
    if model.backtest is None:
        raise HTTPException(status_code=503, detail="Model record not ready")
    # the summary + latest picks; every pick is ~1,800 rows, so that's its own call
    return {k: v for k, v in model.backtest.items() if k != "by_event"}


@router.get("/api/bout-brain/picks")
def bout_brain_picks():
    """Public: every past pick in the record, grouped by event, newest first."""
    if model.backtest is None:
        raise HTTPException(status_code=503, detail="Model record not ready")
    b = model.backtest
    return {k: b[k] for k in ("accuracy", "fights", "events", "trained_on", "from", "to",
                              "confident", "bands", "by_event")}


CARD_METER_TTL = 3600          # a card only changes when bouts are added or dropped
# Bump when _card_meter's logic changes: the cache key only sees bouts and the
# model, so without this a deploy keeps serving the old code's numbers for up
# to an hour (the accent fix did exactly that).
CARD_METER_VERSION = 2
HIGH_CONFIDENCE = 70           # same cut as the record's "confident" picks
HIGH_EDGE_PICKS = 3            # this many 70+ picks makes a green card
CHAOS_SHARE = 0.6              # this share of picks under 60 makes a chaos card
MIN_RATED = 5                  # fewer rated bouts than this: too early for a verdict
# Checked on the 145 full cards in the record: green 35 (24%), mixed 89,
# chaos 21 (14%). Chaos cards really were harder, 57% right against 65%
# elsewhere; at a 50% share, 46% of cards read "chaos" and the label meant nothing.


def _card_bouts(event) -> list:
    """The card's live bouts, one per fighter. A withdrawal leaves the old bout
    in the table as "cancelled", and a rebooked fighter can sit in two live
    rows; only their newest booking counts (same rule as _card_fighters)."""
    seen, bouts = set(), []
    live = [f for f in event.fights if f.status != "cancelled" and f.fighter_a and f.fighter_b]
    for fight in sorted(live, key=lambda f: f.id, reverse=True):
        a, b = normalize_name(fight.fighter_a), normalize_name(fight.fighter_b)
        if a in seen or b in seen:
            continue
        seen.update((a, b))
        bouts.append(fight)
    return bouts


def _card_meter(event, known: dict) -> dict:
    """Bout Brain's confidence across one card, as totals only.

    Per-fight picks are the paid product, so this never says WHO it picked:
    just how sure it is, on average and band by band. Bouts with a fighter
    the model has never seen (mostly UFC debuts) can't be scored and are left
    out of the average rather than counted as coin flips; `rated` vs `total`
    says how many that was.

    `known` maps normalize_name -> the model's spelling, because scraped cards
    carry accents the model's ufcstats names don't ("Benoît Saint Denis" vs
    "Benoit Saint Denis"); an exact match left whole main events unrated."""
    bouts = _card_bouts(event)
    scores = []
    for fight in bouts:
        a = known.get(normalize_name(fight.fighter_a))
        b = known.get(normalize_name(fight.fighter_b))
        if a and b and a != b:
            # rounded, like the record, so a "70" here is a "70" there
            scores.append(round(model.predict_fight_api(a, b)["confidence"]))

    high = sum(s >= HIGH_CONFIDENCE for s in scores)
    mid = sum(60 <= s < HIGH_CONFIDENCE for s in scores)
    low = sum(s < 60 for s in scores)
    if len(scores) < MIN_RATED:
        tier = None                # card still filling up
    elif high >= HIGH_EDGE_PICKS:
        tier = "high"
    elif low >= CHAOS_SHARE * len(scores):
        tier = "chaos"
    else:
        tier = "mixed"

    confident = (model.backtest or {}).get("confident") or {}
    return {
        "event_id": event.id,
        "total": len(bouts),
        "rated": len(scores),
        "average": round(sum(scores) / len(scores)) if scores else None,
        "high": high,
        "mid": mid,
        "low": low,
        "tier": tier,
        # how the 70+ picks have done on the record, to sit next to the count
        "high_record": confident.get("accuracy"),
    }


@router.get("/api/bout-brain/cards")
def bout_brain_cards(db: DBDep):
    """Public: a confidence meter for every upcoming card (see _card_meter).
    Cached on the exact set of live bouts, so a booking change or a new model
    gives a fresh read straight away instead of waiting out the TTL."""
    events = upcoming_events(db, int(time.time()))
    fingerprint = hashlib.sha1(json.dumps([
        (model.backtest or {}).get("to"),
        [(e.id, sorted((f.id, f.fighter_a, f.fighter_b, f.status) for f in e.fights)) for e in events],
    ], default=str).encode()).hexdigest()[:16]
    key = f"bb:cards:v{CARD_METER_VERSION}:{fingerprint}"

    if redis_client is not None:
        try:
            cached = redis_client.get(key)
            if cached is not None:
                return json.loads(cached)
        except RedisError:
            pass

    known = {normalize_name(n): n for n in model.list_fighters()}
    result = {"cards": [_card_meter(e, known) for e in events]}

    if redis_client is not None:
        try:
            redis_client.set(key, json.dumps(result), ex=CARD_METER_TTL)
        except RedisError:
            pass
    return result


@router.get("/api/fighters")
def get_fighters():
    """List every fighter the model knows about this is used to fill the dropdowns
    """
    return {"fighters": model.list_fighters()}


@router.get("/api/fighters/{name}/career")
def fighter_career(name: str, db: DBDep):
    """Career rundown for one fighter: phases, trajectory, and career score."""
    data = career.career_summary_api(name)
    if data is None:
        raise HTTPException(status_code=404, detail="Fighter not found")
    data["image_url"] = _fighter_image(db, name)  
    return data


@router.get("/api/fighters/{name}/bio")
def fighter_bio_endpoint(name: str, db: DBDep):
    """LLM-written career rundown. Cached in Postgres against the fighter's
    fight count, so a given fighter is written about once per bout they take.
    """
    result = fighter_bio.get_or_create(db, name)
    if result.get("body") is None and result.get("reason") == "fighter not found":
        raise HTTPException(status_code=404, detail="Fighter not found")
    return result


@router.get("/api/careers/top")
def top_careers_endpoint(n: int = 10, min_fights: int = 5):
    #max 100 users can search i dont want a siutuation where a user can query 10,000 for example
    n = max(1, min(n, 100))
    return {"careers": career.top_careers(n, min_fights)}

FREE_PREDICTION_LIMIT = 10
@router.post("/api/predict")
def predict(db: DBDep, req: PredictRequest, user: User = Depends(get_curr_user)):
    """Predict a matchup. Returns win probabilities, styles, and the pick and fighhter advantages"""
    # Scraped cards carry accents the model's ufcstats names don't
    # ("Benoît Saint Denis" vs "Benoit Saint Denis"), so match ignoring them.
    names = {normalize_name(n): n for n in model.list_fighters()}
    a, b = names.get(normalize_name(req.fighter_a)), names.get(normalize_name(req.fighter_b))
    if not a or not b:
        raise HTTPException(status_code=404, detail="One or both fighters not found.")
    if a == b:
        raise HTTPException(status_code=400, detail="Pick two different fighters.")
    subscribed = user.subscription_status == "active"
    if not subscribed and user.free_predictions_used >= FREE_PREDICTION_LIMIT:
        raise HTTPException(
            status_code=402,
            detail="You've used your 10 free predictions — subscribe for unlimited.",
        )

    result = model.predict_fight_api(a, b)
    # answer in the caller's spelling, so the UI's pick === fighter_a checks hold
    back = {a: req.fighter_a, b: req.fighter_b}
    for k in ("fighter_a", "fighter_b", "pick"):
        result[k] = back.get(result[k], result[k])
    for f in result.get("factors", []):
        f["favors"] = back.get(f["favors"], f["favors"])
    #only successful predictions
    _charge(db, user, subscribed, result)

    return result


def _charge(db, user, subscribed, result):
    """Burn one free prediction (or none, for subscribers) and stamp the count
    onto the response. Shared by /api/predict and /api/dream so the two can
    never drift apart on how the allowance is spent."""
    if subscribed:
        result["free_remaining"] = None                 # None = unlimited
    else:
        user.free_predictions_used += 1
        db.commit()
        result["free_remaining"] = FREE_PREDICTION_LIMIT - user.free_predictions_used


@router.get("/api/bout/ask")
def bout_ask_meta(user: User = Depends(get_curr_user)):
    """The suggested question chips and how many questions are left today."""
    subscribed = user.subscription_status == "active"
    return {
        "suggested": bout_qa.SUGGESTED,
        "remaining": bout_qa.remaining(user.id, subscribed),
        "limit": bout_qa.SUB_DAILY if subscribed else bout_qa.FREE_WEEKLY,
        "period": "day" if subscribed else "week",
        "sub_limit": bout_qa.SUB_DAILY,      # for the subscribe button's copy
        "subscribed": subscribed,
    }


@router.post("/api/bout/ask", dependencies=[Depends(rate_limit_user("boutqa", limit=10, window=60))])
def bout_ask(req: BoutAskRequest, user: User = Depends(get_curr_user)):
    """Ask Bout Brain one question about a matchup, answered from our stats.
    Names may come from an event card, which spells them its own way, so they
    are matched on the normalised name rather than exactly."""
    a, b = bout_qa.resolve(req.fighter_a), bout_qa.resolve(req.fighter_b)
    missing = [n for n, r in ((req.fighter_a, a), (req.fighter_b, b)) if r is None]
    if missing:
        raise HTTPException(
            status_code=404,
            detail=f"No UFC fights on record for {' or '.join(missing)} yet, so there's nothing to go on.",
        )
    if a == b:
        raise HTTPException(status_code=400, detail="Pick two different fighters.")
    try:
        return bout_qa.ask(a, b, req.question, user.id, user.subscription_status == "active")
    except bout_qa.AskError as e:
        raise HTTPException(status_code=e.status, detail=e.detail)


@router.get("/api/dream/fighters")
def dream_fighters():
    """Fighters with enough UFC fights to split into three career stages —
    a shorter list than /api/fighters, so the dream picker can't offer someone
    the model would then refuse."""
    return {"fighters": model.list_dream_fighters(), "stages": list(model.CAREER_STAGES)}


# The homepage's dream fights: matchups that never happened (or never can),
# each fighter frozen at a named career stage (Early / Prime / Late), which the
# UI always shows. Public and free, because it shows off the feature; booking
# your own still goes through /api/dream and the allowance.
# Skip pairs that actually fought: the model can disagree with a real result
# (it picks Holloway over Volkanovski) and that reads as a bug, not a debate.
DREAM_SHOWCASE = [
    ("Jon Jones", "Prime", "Francis Ngannou", "Prime"),
    ("Ilia Topuria", "Prime", "Islam Makhachev", "Prime"),
    ("Georges St-Pierre", "Early", "Kamaru Usman", "Prime"),
    ("Georges St-Pierre", "Late", "Kamaru Usman", "Prime"),
    ("Anderson Silva", "Prime", "Israel Adesanya", "Prime"),
    ("Anderson Silva", "Late", "Alex Pereira", "Prime"),
    ("Islam Makhachev", "Early", "Khabib Nurmagomedov", "Prime"),
    ("Conor McGregor", "Prime", "Ilia Topuria", "Prime"),
]
_showcase_cache: dict = {}


@router.get("/api/dream/showcase")
def dream_showcase(db: DBDep):
    """Preset dream fights with their results. The model only
    changes on a retrain (startup), so results are computed once per process."""
    if "rows" not in _showcase_cache:
        names = set(model.list_dream_fighters())
        pairs = [p for p in DREAM_SHOWCASE if p[0] in names and p[2] in names]
        pictures = headshots.lookup(db, [n for a, _, b, _ in pairs for n in (a, b)])
        rows = []
        for a, stage_a, b, stage_b in pairs:
            result = model.dream_fight_api(a, stage_a, b, stage_b)
            if result is None:
                continue
            # ufc.com pictures only: Commons ones need a visible credit line
            img = {}
            for side, name in (("a", a), ("b", b)):
                pic = pictures.get(normalize_name(name), {})
                img[f"img_{side}"] = pic.get("image_url") if pic.get("source") == "ufc" else None
            rows.append({**result, **img, "free_remaining": None})
        _showcase_cache["rows"] = rows
    return {"fights": _showcase_cache["rows"]}


@router.post("/api/dream")
def dream(db: DBDep, req: DreamRequest, user: User = Depends(get_curr_user)):
    """Cross-era matchup: each fighter frozen at a career stage (Early/Prime/Late)
    rather than as they are today. Counts against the same free allowance as a
    normal prediction — it is the same model call."""
    names = set(model.list_dream_fighters())
    if req.fighter_a not in names or req.fighter_b not in names:
        raise HTTPException(
            status_code=404,
            detail="One or both fighters don't have enough UFC fights for career stages.",
        )
    if req.stage_a not in model.CAREER_STAGES or req.stage_b not in model.CAREER_STAGES:
        raise HTTPException(status_code=400, detail="Stage must be Early, Prime or Late.")
    # same fighter at two DIFFERENT stages is a legitimate matchup (prime vs late
    # Jones); the same stage twice is not a fight
    if req.fighter_a == req.fighter_b and req.stage_a == req.stage_b:
        raise HTTPException(status_code=400, detail="Pick two different fighters or two different stages.")

    subscribed = user.subscription_status == "active"
    if not subscribed and user.free_predictions_used >= FREE_PREDICTION_LIMIT:
        raise HTTPException(
            status_code=402,
            detail="You've used your 10 free predictions — subscribe for unlimited.",
        )

    result = model.dream_fight_api(req.fighter_a, req.stage_a, req.fighter_b, req.stage_b)
    if result is None:
        raise HTTPException(status_code=404, detail="Couldn't build a career stage for that matchup.")
    _charge(db, user, subscribed, result)

    return result
