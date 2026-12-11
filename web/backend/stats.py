"""shared stats functions, imported by the routers"""
from sqlalchemy import func, case, and_

from .models import User, UFCFight, Pick, GroupMember


def compute_user_stats(db, user_id, event_id=None):
    """
    Stats for a specific user, optionally filtered to a specific event.
    """
    user_picks= (
        db.query(UFCFight, Pick.picked)
        .join(Pick, and_(Pick.fight_id == UFCFight.id, Pick.user_id == user_id))
    )
    # only narrow to one event when the caller asks for it; otherwise it's overall
    if event_id is not None:
        user_picks = user_picks.filter(UFCFight.event_id == event_id)

    user_picks_data = user_picks.all()

    fights = []
    correct = settled = 0 # starts at 0
    for fight, picked in user_picks_data:
        is_settled = fight.winner is not None
        is_correct = is_settled and picked == fight.winner
        if is_settled:
            settled += 1 #number of settled picks
            correct += is_correct 
        fights.append({
            "event_id": fight.event_id,
            "matchup": fight.matchup,
            "fighter_a": fight.fighter_a,
            "fighter_b": fight.fighter_b,
            "img_a": fight.img_a,
            "img_b": fight.img_b,
            "picked": picked,
            "winner": fight.winner,
            "correct": is_correct,
        })

    return {
        "user_id": user_id,
        "event_id": event_id,
        "picks_made": len(fights),
        "fights_settled": settled,
        "correct": correct,
        "winrate": round(correct / settled * 100, 1) if settled else None,
        "fights": fights,
    }


POINTS_PER_CORRECT = 10  
# Worldwide ranking: win rate shrunk toward a coin flip, as if everyone starts
# 5 of 10. A hot 5/6 (83%) no longer outranks 12/17 (71%); the longer your
# run, the closer your score is to your real win rate. Shown rate is raw.
PRIOR_PICKS = 10
PRIOR_RATE = 0.5


def compute_leaderboard(db, user_ids=None, min_settled=3, group_id=None,
                        rank_by="winrate"):
    """A list of users with pick stats, ranked either by winrate or by points.
    """
    leaderboard_query = (
        db.query(
            User.id,                                             # so cards can identify the user
            User.username,                                       # public display name
            User.avatar_url,                                     # profile picture (null → initials fallback)
            func.count(Pick.id).label("total_picks"),            # all picks
            func.count(UFCFight.winner).label("settled"),        # non-null winners = settled
            # when picked == winner it's a correct pick, else 0
            func.sum(case((Pick.picked == UFCFight.winner, 1), else_=0)).label("correct"),
        )
        .join(Pick, Pick.user_id == User.id)
        .join(UFCFight, Pick.fight_id == UFCFight.id)            # inner join fights on picks
    )
    # room-scoped boards narrow to the given members; the global board passes nothing
    if user_ids is not None:
        leaderboard_query = leaderboard_query.filter(User.id.in_(user_ids))

    # reset-on-entry: within a room, count only picks made AFTER the member joined.
    # The join to GroupMember (unique per group+user, so no fan-out) gives each row
    # that member's own join time as the cutoff.
    if group_id is not None:
        leaderboard_query = (
            leaderboard_query.join(GroupMember, and_(GroupMember.user_id == User.id,
                                     GroupMember.group_id == group_id))
             .filter(Pick.created_at >= GroupMember.created_at)
        )

    users_leaderboard_data = (
        leaderboard_query.group_by(User.id)
        .having(func.count(UFCFight.winner) >= min_settled)     # min settled picks to qualify
        .all()
    )

    board = []
    for uid, username, avatar_url, total, settled, correct in users_leaderboard_data:
        correct = correct or 0
        winrate = round(correct / settled * 100, 1) if settled else None
        board.append({
            "id": uid,                       # used to send a friend invite from a card
            "name": username,                # public display name
            "avatar_url": avatar_url,        # null → Avatar shows initials fallback
            "total_picks": total,
            "settled": settled,
            "correct": correct,
            "winrate": winrate,
            "points": correct * POINTS_PER_CORRECT,
            "score": (correct + PRIOR_PICKS * PRIOR_RATE) / (settled + PRIOR_PICKS),
        })

    # sort the board
    if rank_by == "points":
        board.sort(key=lambda r: (r["points"], r["total_picks"]), reverse=True)
    else:
        board.sort(
            key=lambda r: (r["score"], r["total_picks"]),
            reverse=True,
        )
    return board
