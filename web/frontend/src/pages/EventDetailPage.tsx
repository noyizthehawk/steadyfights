import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { getUpcomingEvents, getMyPicks, me, makePick, clearPick, getEventPunditPicks,
         getFighterTags, AuthError, type UFCEvent, type EventPunditPicks,
         type FighterTags as FighterTagMap } from "../api";
import { picksLocked, punditPicksVisible } from "../lib/lock";
import { PunditCluster } from "../components/PunditCluster";
import { Flag } from "../components/Flag";
import EventComments from "../components/EventComments";
import { FighterTags, ScoreChip } from "../components/FighterTags";
import { AskBoutBrain } from "../components/AskBoutBrain";
import { SharePicks } from "../components/SharePicks";
import { CardMeterPanel } from "../components/CardMeter";

export default function EventDetailPage() {
   //slug from route
    const { slug } = useParams<{ slug: string }>();
    const navigate = useNavigate();
    const [event, setEvent] = useState<UFCEvent | null>(null);
    const [error, setError] = useState<string>("");
    // the current user's picks for this event, as { fight_id: picked fighter }
    const [picks, setPicks] = useState<Record<number, string>>({});
    // null until picks lock for this card, or if the fetch fails
    const [pundits, setPundits] = useState<EventPunditPicks | null>(null);
    // Fetched separately from the card so the fights paint immediately and the
    // badges fill in — same split as pundit picks. Empty object until then, so
    // the lookups below just return undefined and render nothing.
    const [tags, setTags] = useState<FighterTagMap>({});
    // which fight's Ask Bout Brain panel is open, if any
    const [askOpen, setAskOpen] = useState<number | null>(null);
    // for the share-picks image; null when logged out (no picks to share anyway)
    const [username, setUsername] = useState<string | null>(null);
    useEffect(() => {
        me().then((u) => setUsername(u.username)).catch(() => {});
    }, []);

    //when slug changes
    useEffect(() => {
        getUpcomingEvents()
            .then((events) => {
                // find the event whose link ends with this slug
                const match = events.find(
                    (e) => e.event_link.split("/").filter(Boolean).pop() === slug
                );
                if (!match) setError("Event not found");
                else setEvent(match);
            })
            .catch((e) => setError(e instanceof Error ? e.message : "Failed to load event"));
        
        getMyPicks().then(setPicks);
    }, [slug]);

    // Pundit picks, once picks are locked for THIS card. The server withholds
    // them before that, so this is a courtesy check rather than the real gate —
    // it just avoids a request that would come back empty.
    useEffect(() => {
        if (!event || !punditPicksVisible(event.date)) {
            setPundits(null);
            return;
        }
        getEventPunditPicks(event.id)
            .then(setPundits)
            // a missing pundit section is not worth breaking the page over
            .catch(() => setPundits(null));
    }, [event]);

    useEffect(() => {
        if (!event) return;
        getFighterTags(event.id)
            // Missing badges are not worth breaking the card over.
            .then(setTags)
            .catch(() => setTags({}));
    }, [event]);

    // Click a fighter: pick them, or — if they're already your pick — un-pick
    // entirely (toggle off). Logged-out users get sent to login.
    async function handlePick(fightId: number, fighter: string) {
        // mirror the backend lock so a locked click never even fires (it'd 403)
        if (picksLocked(event?.date)) return;
        const isCurrent = picks[fightId] === fighter;
        try {
            if (isCurrent) {
                await clearPick(fightId);
                setPicks((prev) => {
                    const next = { ...prev };
                    delete next[fightId];
                    return next;
                });
            } else {
                await makePick(fightId, fighter);
                setPicks((prev) => ({ ...prev, [fightId]: fighter }));
            }
        } catch (e) {
            if (e instanceof AuthError) navigate("/login");
            else setError(e instanceof Error ? e.message : "Could not save pick");
        }
    }

    if (error) return <p className="error">{error}</p>;
    if (!event) return <p>Loading…</p>;

    const locked = picksLocked(event.date);

    return (
        <div className="event-detail w-full px-6 py-8">
            {/* max-w-6xl to match the two-column row below, so the title lines up
                with the left edge of the discussion column rather than floating
                above the middle of the page. */}
            <div className="mx-auto max-w-6xl">
                <h1 className="mb-1 text-2xl font-bold text-white">{event.title}</h1>
                <p className="text-sm text-zinc-400">
                    {new Date(event.date * 1000).toLocaleDateString()} · {event.venue ?? "TBA"}
                </p>
                {username && <SharePicks event={event} picks={picks} username={username} tags={tags} />}
                {locked && (
                    // mb-10, not mb-6: this banner and the disabled PICK buttons
                    // below say the same thing, and sitting them close together
                    // read as one repeated message rather than a heading and its
                    // consequence.
                    <p className="mt-4 mb-10 inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-amber-400">
                        Picks are locked for this event
                    </p>
                )}
                {!locked && <div className="mb-8" />}
            </div>

            {/* One row, same shape as the landing page: stacked on mobile, two
                columns from lg up. */}
            <section className="mx-auto flex max-w-6xl flex-col gap-6 lg:flex-row">
                {/* Left — discussion. order-2 on mobile so the card itself stays
                    the first thing you see on a phone; order-1 from lg so it
                    takes the left column on desktop. */}
                <aside className="order-2 lg:order-1 lg:w-96 lg:shrink-0">
                    {/* Bout Brain's read on the card sits above the war room,
                        so it never pushes the fights down */}
                    <CardMeterPanel eventId={event.id} />
                    <EventComments eventId={event.id} />
                </aside>

                {/* Right — the fight card. min-w-0 so long fighter names wrap
                    instead of forcing the flex row wider than its container.
                    Still capped at max-w-3xl: a fight row stretched across a
                    laptop puts the two fighters at opposite edges with a desert
                    between them, and reads worse as a pair. */}
                <div className="order-1 min-w-0 flex-1 lg:order-2">
                    {/* ml-auto: the cap can leave slack in this column on wide
                        screens, and left-aligned that slack sits on the right as
                        a gap. Pushing the list to the end of the column lines its
                        right edge up with the header above it. */}
                    <ul className="ml-auto max-w-3xl space-y-3">
                        {event.fights.map((fight) => {
                            const pickedA = picks[fight.id] === fight.fighter_a;
                            const pickedB = picks[fight.id] === fight.fighter_b;
                            return (
                            // Each fighter is a self-contained column (avatar, name, odds, its own
                            // PICK button) with "vs" between them, so the two sides stay aligned at
                            // any width instead of collapsing into one cramped flex row on a phone.
                            <li
                                key={fight.id}
                                className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 rounded-lg bg-zinc-800 p-3 text-white sm:gap-4 sm:p-4"
                            >
                                {/* fighter a */}
                                <div className="flex min-w-0 flex-col items-center gap-2 sm:flex-row sm:items-center sm:gap-3">
                                    {fight.img_a && (
                                        // shrink-0 keeps the box square — without it flex squeezes the
                                        // width and object-cover crops a full-body sliver.
                                        <img src={fight.img_a} alt={fight.fighter_a} className="h-14 w-14 shrink-0 rounded-full object-cover object-top sm:h-16 sm:w-16" />
                                    )}
                                    {/* max-w-full: on a phone the column is items-center, which sizes
                                        this block to its text and lets a long name run past the card.
                                        The name wraps there instead; from sm up it truncates. */}
                                    <div className="min-w-0 max-w-full text-center sm:text-left">
                                        <FighterTags tag={tags[fight.fighter_a]} />
                                        <span className="flex items-center justify-center gap-1.5 sm:justify-start">
                                            <Link to={`/fighters/${encodeURIComponent(fight.fighter_a)}/career`} className="min-w-0 break-words text-sm font-semibold hover:text-red-400 sm:truncate sm:text-base">{fight.fighter_a}</Link>
                                            <ScoreChip tag={tags[fight.fighter_a]} />
                                        </span>
                                        <p className="flex items-center justify-center gap-1.5 text-xs text-zinc-400 sm:justify-start">
                                            <Flag src={fight.flag_a} country={fight.country_a} />
                                            {fight.odds_a ?? "—"}
                                        </p>
                                        <PunditCluster
                                            voters={(pundits?.picks[String(fight.id)]?.voters ?? [])
                                                .filter((v) => v.picked === fight.fighter_a)}
                                        />
                                    </div>
                                </div>

                                <span className="self-center text-zinc-500">vs</span>

                                {/* fighter B */}
                                <div className="flex min-w-0 flex-col items-center gap-2 sm:flex-row-reverse sm:items-center sm:gap-3">
                                    {fight.img_b && (
                                        <img src={fight.img_b} alt={fight.fighter_b} className="h-14 w-14 shrink-0 rounded-full object-cover object-top sm:h-16 sm:w-16" />
                                    )}
                                    <div className="min-w-0 max-w-full text-center sm:text-right">
                                        <FighterTags tag={tags[fight.fighter_b]} mirrored />
                                        <span className="flex items-center justify-center gap-1.5 sm:justify-end">
                                            <ScoreChip tag={tags[fight.fighter_b]} />
                                            <Link to={`/fighters/${encodeURIComponent(fight.fighter_b)}/career`} className="min-w-0 break-words text-sm font-semibold hover:text-red-400 sm:truncate sm:text-base">{fight.fighter_b}</Link>
                                        </span>
                                        <p className="flex items-center justify-center gap-1.5 text-xs text-zinc-400 sm:justify-end">
                                            <Flag src={fight.flag_b} country={fight.country_b} />
                                            {fight.odds_b ?? "—"}
                                        </p>
                                        <PunditCluster
                                            voters={(pundits?.picks[String(fight.id)]?.voters ?? [])
                                                .filter((v) => v.picked === fight.fighter_b)}
                                        />
                                    </div>
                                </div>

                                {/* pick A / pick B sit under their own fighter */}
                                <button
                                    onClick={() => handlePick(fight.id, fight.fighter_a)}
                                    disabled={locked}
                                    title={locked ? "Picks are locked" : pickedA ? "Tap to remove your pick" : `Pick ${fight.fighter_a}`}
                                    className={`btn w-full rounded px-3 py-1 text-sm font-display ${
                                        locked
                                            ? `cursor-not-allowed ${pickedA ? "bg-red-600/60" : "bg-zinc-800 text-zinc-600"}`
                                            : pickedA ? "bg-red-600" : "bg-zinc-700 hover:bg-red-600"
                                    }`}
                                >
                                    {pickedA ? "PICKED" : "PICK"}
                                </button>

                                <span aria-hidden="true" />

                                <button
                                    onClick={() => handlePick(fight.id, fight.fighter_b)}
                                    disabled={locked}
                                    title={locked ? "Picks are locked" : pickedB ? "Tap to remove your pick" : `Pick ${fight.fighter_b}`}
                                    className={`btn w-full rounded px-3 py-1 text-sm font-display ${
                                        locked
                                            ? `cursor-not-allowed ${pickedB ? "bg-blue-600/60" : "bg-zinc-800 text-zinc-600"}`
                                            : pickedB ? "bg-blue-600" : "bg-zinc-700 hover:bg-blue-600"
                                    }`}
                                >
                                    {pickedB ? "PICKED" : "PICK"}
                                </button>

                                {/* Ask Bout Brain, right where the pick happens. One
                                    open at a time so the card doesn't turn into a wall
                                    of answers. */}
                                {/* Hidden for a debutant: their tag comes back null (no UFC
                                    fights), so there'd be nothing to answer from. Undefined
                                    just means the tags haven't loaded yet. */}
                                {tags[fight.fighter_a] !== null && tags[fight.fighter_b] !== null && (
                                <div className="col-span-3 -mb-1 flex justify-center">
                                    <button
                                        type="button"
                                        onClick={() => setAskOpen(askOpen === fight.id ? null : fight.id)}
                                        aria-expanded={askOpen === fight.id}
                                        className="bg-transparent px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:text-white"
                                        style={{ fontFamily: "var(--mono)" }}
                                    >
                                        {askOpen === fight.id ? "Close" : "Ask Bout Brain about this fight"}{" "}
                                        <span aria-hidden>{askOpen === fight.id ? "▴" : "▾"}</span>
                                    </button>
                                </div>
                                )}
                                {askOpen === fight.id && (
                                    <div className="col-span-3 overflow-hidden rounded-md bg-black">
                                        <AskBoutBrain fighterA={fight.fighter_a} fighterB={fight.fighter_b} framed={false} />
                                    </div>
                                )}
                            </li>
                            );
                        })}
                    </ul>
                </div>
            </section>
        </div>
    );
}
