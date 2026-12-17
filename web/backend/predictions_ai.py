
import logging
import re
import time
from datetime import datetime

import anthropic
from pydantic import BaseModel
from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api.proxies import WebshareProxyConfig, GenericProxyConfig

from .youtube import fetch_channel_uploads, fetch_channel_avatar
from .config import (
    ANTHROPIC_API_KEY,
    WEBSHARE_PROXY_USERNAME, WEBSHARE_PROXY_PASSWORD, YT_PROXY_URL,
)
from .models import Pick, NotableExtraction, User, UFCEvent, UFCFight
from part_2.career import normalize_name

log = logging.getLogger(__name__)


def _proxy_mode() -> str:
    """Which egress path transcript requests take. Logged on failure: a block
    while routed through Webshare and a block with no proxy at all look the
    same from the exception, but mean opposite things — the first is a bad
    Webshare package (their "Proxy Server" tier is datacenter IPs, which
    YouTube blocks exactly like Railway's; only "Residential" works), the
    second is env vars not reaching the app."""
    if WEBSHARE_PROXY_USERNAME and WEBSHARE_PROXY_PASSWORD:
        return "webshare"
    if YT_PROXY_URL:
        return "generic-proxy"
    return "direct (no proxy configured)"


def _yt_api() -> YouTubeTranscriptApi:
    """YouTubeTranscriptApi, routed through a residential proxy when one is
    configured"""
    if WEBSHARE_PROXY_USERNAME and WEBSHARE_PROXY_PASSWORD:
        return YouTubeTranscriptApi(proxy_config=WebshareProxyConfig(
            proxy_username=WEBSHARE_PROXY_USERNAME,
            proxy_password=WEBSHARE_PROXY_PASSWORD,
        ))
    if YT_PROXY_URL:
        return YouTubeTranscriptApi(proxy_config=GenericProxyConfig(
            http_url=YT_PROXY_URL, https_url=YT_PROXY_URL,
        ))
    return YouTubeTranscriptApi()



_TRANSCRIPT_ERRORS = {
    "RequestBlocked": "youtube blocked the request (rate/reputation)",
    "IpBlocked": "youtube blocked this IP (rate/reputation)",
    "TranscriptsDisabled": "uploader disabled captions",
    "NoTranscriptFound": "no captions in a requested language",
    "VideoUnavailable": "video unavailable (private/deleted)",
    "VideoUnplayable": "video unplayable",
    "AgeRestricted": "age-restricted, needs authentication",
    "PoTokenRequired": "youtube demanded a proof-of-origin token",
    "InvalidVideoId": "malformed video id",
}


# How often a [mm:ss] marker goes into the transcript. Every snippet would
# roughly double the tokens; every 15 seconds is close enough to land the
# viewer on the call, for ~20-30% more input.
TIMESTAMP_EVERY = 15


def _mmss(seconds: float) -> str:
    s = int(seconds)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def _with_timestamps(snippets) -> str:
    """Transcript text with a [mm:ss] marker every TIMESTAMP_EVERY seconds, so
    the model can say where in the video each pick is made."""
    parts, next_mark = [], 0.0
    for sn in snippets:
        if sn.start >= next_mark:
            parts.append(f"[{_mmss(sn.start)}]")
            next_mark = sn.start + TIMESTAMP_EVERY
        parts.append(sn.text)
    return " ".join(parts)


def _seconds(said_at: str | None) -> int | None:
    """'14:32' or '1:02:05' -> seconds; anything else -> None."""
    if not said_at:
        return None
    try:
        nums = [int(x) for x in said_at.strip().strip("[]").split(":")]
    except ValueError:
        return None
    if len(nums) == 2:
        return nums[0] * 60 + nums[1]
    if len(nums) == 3:
        return nums[0] * 3600 + nums[1] * 60 + nums[2]
    return None


def get_transcript(video_id: str) -> tuple[str | None, str]:
    """Returns (text, reason). `reason` is only meaningful when text is None.
    The text carries [mm:ss] markers (see _with_timestamps)."""
    try:
        fetched = _yt_api().fetch(video_id)
        text = _with_timestamps(fetched).strip()
        if text:
            return text, ""
        return None, "transcript was empty"
    except Exception as e:
        name = type(e).__name__
        mode = _proxy_mode()
        reason = _TRANSCRIPT_ERRORS.get(name, f"transcript fetch failed: {name}")
        reason = f"{reason} [via {mode}]"
        log.warning("transcript fetch failed for %s: %s via %s (%s)",
                    video_id, name, mode, reason)
        return None, reason

_STOP = {"ufc", "fight", "night", "full", "card", "predictions", "prediction",
         "vs", "and", "the", "center", "centre", "arena", "stadium", "at", "co"}


_PUNCT = re.compile(r"[^a-z0-9]+")

# Name tails that are not surnames. Taking parts[-1] blindly made "Rosas Jr."
# contribute the surname "jr", which then matched any title mentioning a junior
# and scored a free point toward the `specific >= 2` gate below.
_NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}


def _clean(text) -> str:
    """Normalized text with punctuation flattened to spaces.
    anyhting that isnt a number or text is replaced with a space
    """
    return _PUNCT.sub(" ", normalize_name(text or "")).strip()


def _event_number(text: str) -> str | None:
    """event number from text, if any"""
    event_number_string = re.search(r"ufc[\s-]*(\d{2,4})\b", text.lower())
    return event_number_string.group(1) if event_number_string else None


def _last_names(fighters: list[str]) -> set[str]:
    """Last names of fighters(list[str]). it return a set of last names so there isnt any duplciates. put that in mind"""
    out = set() # using a set here, but just put in mind there can be a very rare situation in future where two fighters have the same last name
    for fighter in fighters:
        fighter_name_split =  _clean(fighter).split()
        parts = [part for part in fighter_name_split
                 if part not in _NAME_SUFFIXES and not part.isdigit()]
        if parts:
            out.add(parts[-1]) # grab the last name with -1
    return out


def distinctive_words(*texts) -> set[str]:
    """Words that occur in the text"""
    words = set()
    for text in texts:
        for word in _clean(text).split():
            if len(word) > 3 and word not in _STOP and not word.isdigit():
                words.add(word)
    return words


def find_prediction_video(channel_id: str, event) -> dict | None:
    """Best-matching prediction video for `event` on the channel, or None.
    Multi-signal scoring"""
    try:
        uploads = fetch_channel_uploads(channel_id, limit=30)
    except Exception:
        return None
    if not uploads:
        return None

    fights = list(event.fights)
    ev_num = _event_number(f"{event.title} {event.event_link}") #exctract numbers

   
    main_last_names = {last_name for last_name in _last_names(re.split(r"\bvs\.?\b", event.title)) if len(last_name) >= 3} #eg {'Ferreira', 'Silva'}
    all_ln = {last_name for last_name in _last_names([fight.fighter_a for fight in fights] + [fight.fighter_b for fight in fights]) if len(last_name) >= 3}
    other_ln = all_ln - main_last_names                                  # non-headliner card surnames
    venue_words = {word for word in distinctive_words(event.venue) if len(word) >= 4}

    
    series_words = {word for word in distinctive_words(getattr(event, "series", None)) if len(word) >= 4}
    ev_date = event.date

    best, best_total = None, 0
    for video in uploads:
        title = _clean(video["title"])
        title_words = set(title.split())   # WHOLE words so 'ce' can't match 'chance'

        
        days_before = None
        if video["published_at"] and ev_date: # if there is a published date and event date
            try:
                video_publish_date = datetime.fromisoformat(video["published_at"].replace("Z", "+00:00")).timestamp()
                days_before = (ev_date - video_publish_date) / 86400
            except Exception:
                days_before = None
            if days_before is not None and (days_before < -14 or days_before > 120): # no farther than 120 days
                continue  # far outside the plausible window skip

        #scorer
        specific = 0
        if ev_num and re.search(rf"ufc\s*{ev_num}\b", title):
            specific += 6                                  # exact event number = strongest, unambiguous id
        if series_words & title_words:
            specific += 6                                  # brand ("noche") — as unambiguous as a number
        specific += 2 * len(main_last_names & title_words)         # headliner surname
        specific += 1 * len(other_ln & title_words)        # other card surname
        specific += 1 * len(venue_words & title_words)     # distinctive venue word

      
        if specific < 2:
            continue  # not about this event

        #is it a full card predciton video? sometimes youtubers make rant vids
        total = specific
        if "full card" in title:
            total += 4
        if "breakdown" in title:
            total += 3
        if "predictions" in title:      # plural = the whole card
            total += 3
        elif "prediction" in title:     # singular = often just one fight
            total += 2
        if days_before is not None and -3 <= days_before <= 21:
            total += 2

        if total > best_total:
            best, best_total = video, total

    return best


# Haiku: picking one of two given names per fight, against a strict schema,
# is extraction — the cheapest model does it, at ~$0.002 for a long transcript.
MODEL = "claude-haiku-5-5"

_client = None


def _anthropic():
    """Anthropic client, built lazily so the app boots without a key. The SDK
    retries 408/409/429/5xx (incl. 529 overloaded) with backoff on its own;
    3 retries matches what the old Gemini client was configured to do."""
    global _client
    if _client is None:
        _client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY, max_retries=3)
    return _client


def is_configured() -> bool:
    return bool(ANTHROPIC_API_KEY)


# One extracted pick per fight. fighter_a/fighter_b are echoed back so we can
# align the result to the card; predicted_winner is one of them, or null.
class _FightPick(BaseModel):
    fighter_a: str
    fighter_b: str
    predicted_winner: str | None
    said_at: str | None   # "mm:ss" marker nearest where the pick is made


class _Predictions(BaseModel):
    picks: list[_FightPick]


_PROMPT = (
    "You extract a UFC pundit's fight predictions from a video transcript. "
    "You are given the fight card and the transcript. For EACH fight on the card, "
    "decide which fighter the speaker predicted to WIN. Rules:\n"
    "- predicted_winner must be EXACTLY one of the two fighter names given for that "
    "fight, or null.\n"
    "- Use only what the transcript actually says. If the speaker did not give a clear "
    "pick for a fight, return null — do not guess.\n"
    "- Return every fight from the card, in the same order.\n"
    "- The transcript has [mm:ss] time markers. For each pick, set said_at to the "
    "marker just before the speaker states that pick (copy it exactly, e.g. \"14:30\"). "
    "Use null if there is no pick."
)


def extract_picks(transcript: str, fights: list[dict]) -> list[dict]:
    card_lines = "\n".join(
        f"{i+1}. {fight['fighter_a']} vs {fight['fighter_b']}" for i, fight in enumerate(fights)
    )
    user = (
        f"FIGHT CARD:\n{card_lines}\n\n"
        f"TRANSCRIPT:\n{transcript}"
    )

    # messages.parse + output_format constrains the reply to the _Predictions
    # schema and validates it, so there's no JSON to hand-parse.
    # effort set explicitly: Haiku 5.5 thinks by default (at "medium"), which
    # earns its keep here — pundits hedge, and "do not guess" needs judgment.
    # Thinking counts toward max_tokens, hence the headroom over a ~15-row list.
    resp = _anthropic().messages.parse(
        model=MODEL,
        max_tokens=16000,
        system=_PROMPT,
        output_config={"effort": "medium"},
        output_format=_Predictions,
        messages=[{"role": "user", "content": user}],
    )
    # A safety decline is a 200 with no parsed output, and Haiku has no
    # server-side fallback. Raise so run_extraction records a failure and the
    # pair stays open for a retry, instead of saving zero picks as if the
    # pundit had made none.
    if resp.stop_reason == "refusal":
        category = resp.stop_details.category if resp.stop_details else None
        raise RuntimeError(f"model declined ({category})")
    if resp.parsed_output is None:
        raise RuntimeError(f"no structured output (stop_reason={resp.stop_reason})")
    return [p.model_dump() for p in resp.parsed_output.picks]


# save picks — match names  fights, upsert Picks 
def _save_picks(db, user_id: int, event, extracted: list[dict]) -> dict:
    """Turn extracted {fighter_a, fighter_b, predicted_winner} into Pick rows for
    user_id. Matches each pick back to a real fight by normalized fighter pair
    (order-independent) and the winner to that fight's stored name. Upserts, so
    re-running updates rather than duplicates. Returns a review summary."""
    # normalized fighter-pair -> the real fight
    pair_map = {
        frozenset({normalize_name(fight.fighter_a), normalize_name(fight.fighter_b)}): fight
        for fight in event.fights
    }

    created = updated = no_pick = unmatched = 0
    handled = set()   # fight ids already processed this batch
    for extracted_fight in extracted:
        winner = extracted_fight.get("predicted_winner")
        if not winner:
            no_pick += 1
            continue
        fight = pair_map.get(frozenset({normalize_name(extracted_fight["fighter_a"]), normalize_name(extracted_fight["fighter_b"])}))
        if fight is None:
            unmatched += 1
            continue
       
        if fight.id in handled:
            continue
        handled.add(fight.id)
        winners_name = normalize_name(winner)
        if winners_name == normalize_name(fight.fighter_a):
            picked = fight.fighter_a
        elif winners_name == normalize_name(fight.fighter_b):
            picked = fight.fighter_b
        else:
            unmatched += 1   # LLM returned a name that's neither corner
            continue
        # indempontency guard
        seconds = _seconds(extracted_fight.get("said_at"))
        existing = db.query(Pick).filter_by(user_id=user_id, fight_id=fight.id).first()
        if existing:
            if existing.picked != picked:
                existing.picked = picked
                updated += 1
            if seconds is not None:
                existing.video_seconds = seconds
        else:
            db.add(Pick(user_id=user_id, fight_id=fight.id, picked=picked, video_seconds=seconds))
            created += 1

    return {"created": created, "updated": updated, "no_pick": no_pick, "unmatched": unmatched}


def _save_source_video(db, user_id: int, event_id: int, video_id: str) -> None:
    existing = db.query(NotableExtraction).filter_by(user_id=user_id, event_id=event_id).first()
    if existing:
        existing.video_id = video_id
    else:
        db.add(NotableExtraction(user_id=user_id, event_id=event_id, video_id=video_id))


def run_extraction(db, user, event, video_id: str | None = None) -> dict:
  
    if not is_configured():
        return {"ok": False, "reason": "ANTHROPIC_API_KEY not configured"}
    if not video_id and not user.youtube_channel_id:
        return {"ok": False, "reason": "user has no linked YouTube channel"}

    vid = video_id
    if not vid:
        match = find_prediction_video(user.youtube_channel_id, event)
        if not match:
            return {"ok": False, "reason": "no matching prediction video found"}
        vid = match["video_id"]

    transcript, reason = get_transcript(vid)
    if not transcript:
        return {"ok": False, "reason": reason, "video_id": vid}

    fights = [{"fighter_a": f.fighter_a, "fighter_b": f.fighter_b} for f in event.fights]
    try:
        extracted = extract_picks(transcript, fights)
    except Exception as e:
        # The exception class alone is unactionable — an overloaded model, a
        # bad key and a malformed request all surface as API errors. The status
        # code separates "retry later" from "you broke something". (The SDK has
        # already retried 429/5xx before raising.)
        code = getattr(e, "status_code", None)
        detail = {
            401: "anthropic api key rejected",
            429: "anthropic rate limit (retried and still failed)",
            529: "anthropic overloaded (transient, retried and still failed)",
        }.get(code, f"{type(e).__name__}" + (f" {code}" if code else ""))
        log.warning("extraction failed for %s: %s: %s", vid, detail, str(e)[:300])
        return {"ok": False, "reason": f"extraction failed: {detail}", "video_id": vid}

    summary = _save_picks(db, user.id, event, extracted)

    
    saved = summary["created"] + summary["updated"]
    if saved:
        _save_source_video(db, user.id, event.id, vid)
    db.commit()
    return {
        "ok": bool(saved),
        "video_id": vid,
        **summary,
        **({} if saved else
           {"reason": "extracted no usable picks — pair left open for a retry"}),
    }


def _refresh_avatars(db, pundits) -> int:
    """Re-read each pundit's channel picture. We hotlink YouTube's image, and
    when a channel changes its picture the old link dies (403), so the daily
    sweep keeps them current. One cheap API call per pundit."""
    updated = 0
    for pundit in pundits:
        url = fetch_channel_avatar(pundit.youtube_channel_id)
        if url and url != pundit.avatar_url:
            pundit.avatar_url = url
            updated += 1
    if updated:
        db.commit()
    return updated


def run_extraction_sweep(db, within_days: int = 10, reextract: bool = False) -> dict:
    """Cron entrypoint: run the AI pipeline across ALL upcoming events (within
    `within_days`) x all notable pundits. Idempotent and self-healing, so a
    scheduler can safely hit this daily.

    An already-extracted pair is re-matched, not blindly skipped: if the channel
    has since uploaded a video that now scores higher than the stored one, the
    pair is redone against it. `reextract=True` is the blunter override, forcing
    every pair to be redone whether or not its best match changed."""
    now = int(time.time())
    horizon = now + within_days * 86400
    events = (
        db.query(UFCEvent)
        .filter(UFCEvent.date > now, UFCEvent.date <= horizon)
        .order_by(UFCEvent.date)
        .all()
    )
    
    events = [event for event in events if "road-to-ufc" not in (event.event_link or "").lower()] #skip road to ufc events
    pundits = (
        db.query(User)
        .filter(User.is_notable.is_(True), User.youtube_channel_id.isnot(None))
        .all()
    )

    tally = {"events": len(events), "pundits": len(pundits),
             "extracted": 0, "skipped": 0, "no_video": 0, "failed": 0,
             "avatars_updated": _refresh_avatars(db, pundits)}
    details = []
    for event in events:
        for pundit in pundits:
            # skip pairs we've already extracted (unless forced)
            better_video = None
            if not reextract:
                already = (
                    db.query(NotableExtraction)
                    .filter_by(user_id=pundit.id, event_id=event.id)
                    .first()
                )
                
                if already: # if we already have a video
                    match = find_prediction_video(pundit.youtube_channel_id, event)
                    if match and match["video_id"] != already.video_id: #icheck if its matching thr nre prediction video we see
                        better_video = match["video_id"] # if it isnt, we have a better video

                if already and not better_video:
                    
                    tally["skipped"] += 1
                    n_picks = (
                        db.query(Pick)
                        .join(UFCFight, Pick.fight_id == UFCFight.id)
                        .filter(Pick.user_id == pundit.id, UFCFight.event_id == event.id)
                        .count()
                    )
                    details.append({
                        "user": pundit.username,
                        "event": event.title,
                        "ok": n_picks > 0,
                        "skipped": True,
                        "reason": "already extracted" if n_picks
                                  else "already extracted but saved ZERO picks",
                        "picks": n_picks,
                        "video_id": already.video_id,
                        "extracted_at": already.created_at.isoformat() if already.created_at else None,
                    })
                    continue

            try:
                # Reuse the id just matched above rather than making
                # run_extraction fetch the channel's uploads a second time.
                res = run_extraction(db, pundit, event, video_id=better_video)
            except Exception as e:
                db.rollback()   # keep the session usable for the next pundit
                res = {"ok": False, "reason": f"crashed: {type(e).__name__}"}
            if better_video:
                res = {**res, "replaced_stale_match": True}

            if res.get("ok"):
                tally["extracted"] += 1
            elif "no matching prediction video" in res.get("reason", ""):
                tally["no_video"] += 1
            else:
                tally["failed"] += 1
            details.append({"user": pundit.username, "event": event.title, **res})

    return {**tally, "details": details}
