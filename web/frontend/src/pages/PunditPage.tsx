import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getPundit, type PunditCard, type PunditPick, type PunditProfile } from "../api";
import { Avatar } from "../components/Avatar";
import { ImageOr } from "../components/NoImage";
import { Streak } from "./PunditsPage";
import { lastName } from "../components/BoutBrainRecord";
import { DotLink } from "../components/DotLink";
import { VideoFacade } from "../components/VideoFacade";

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };

const mmss = (s: number) =>
  s >= 3600
    ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** One pundit: their record, then every card they predicted with the video
 *  and each pick, linking to the moment they made the call where we have it. */
export default function PunditPage() {
  const { id } = useParams();
  const [p, setP] = useState<PunditProfile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getPundit(Number(id)).then(setP).catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [id]);

  if (error) return <div className="page"><p className="error">{error}</p></div>;
  if (!p) return null;

  return (
    <div className="page text-left">
      <DotLink to="/pundits" label="All pundits" />

      <div className="mt-4 flex items-center gap-4 rounded-xl border border-zinc-800 bg-black p-4">
        <Avatar url={p.avatar_url} name={p.username} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="truncate text-base text-white" style={DISPLAY}>{p.username}</div>
            <Streak n={p.streak} />
          </div>
          <div className="mt-1 text-sm italic text-zinc-400" style={RUNDOWN}>
            {p.correct} of {p.settled} right across {p.cards} cards
          </div>
          {p.youtube_channel_id && (
            <div className="mt-3">
              <DotLink href={`https://www.youtube.com/channel/${p.youtube_channel_id}`} label="Their channel" />
            </div>
          )}
        </div>
        <div className="shrink-0 text-right text-3xl leading-none text-white tabular-nums" style={DISPLAY}>
          {p.winrate ?? "—"}
          {p.winrate !== null && <span className="text-[#d33a2c]">%</span>}
        </div>
      </div>

      {/* every card the same tile shape, two across on wider screens; only an
          opened pick list makes one taller */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:items-start">
        {p.cards_detail.map((c) => <Card key={c.event_id} card={c} />)}
      </div>
    </div>
  );
}

function Card({ card }: { card: PunditCard }) {
  // where the video is playing from; null = still the thumbnail
  const [start, setStart] = useState<number | null>(null);
  const [showPicks, setShowPicks] = useState(false);
  const date = card.date ? new Date(card.date * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  // a pick's timestamp opens the list's video at that moment
  const playFrom = (s: number) => setStart(s);
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
      {card.video_id ? (
        <VideoFacade videoId={card.video_id} title={`${card.title} predictions`} start={start} onPlay={playFrom} />
      ) : (
        <ImageOr src={card.poster} alt={card.title} className="aspect-video w-full object-cover" />
      )}

      <div className="p-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] uppercase text-white" style={DISPLAY}>{card.title}</div>
            <div className="mt-1 text-xs italic text-zinc-500" style={RUNDOWN}>{date}</div>
          </div>
          {card.settled > 0 ? (
            <div className="shrink-0 text-sm text-white tabular-nums" style={DISPLAY}>{card.correct}/{card.settled}</div>
          ) : (
            <div className="shrink-0 text-xs italic text-zinc-500" style={RUNDOWN}>Not fought yet</div>
          )}
        </div>

        {/* the night at a glance: one dot per pick, green right, red wrong,
            grey not fought yet */}
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`${card.correct} right of ${card.settled}`}>
          {card.picks.map((pk) => (
            <span
              key={pk.fight_id}
              title={`${lastName(pk.picked)} over ${lastName(pk.picked === pk.fighter_a ? pk.fighter_b : pk.fighter_a)}`}
              className={`h-2 w-2 rounded-full ${pk.correct === null ? "bg-zinc-700" : pk.correct ? "bg-emerald-500" : "bg-[#d33a2c]"}`}
            />
          ))}
        </div>

        <div className="mt-3 flex items-center justify-end gap-6">
          {start !== null && <DotLink label="Close video" active onClick={() => setStart(null)} />}
          <DotLink label={showPicks ? "Hide picks" : "Picks"} active={showPicks} onClick={() => setShowPicks((v) => !v)} />
        </div>
      </div>

      {showPicks && (
        <ul className="m-0 list-none divide-y divide-zinc-900 border-t border-zinc-900 p-0">
          {card.picks.map((pk) => (
            <PickRow key={pk.fight_id} pick={pk} canPlay={!!card.video_id} playing={start} onPlay={playFrom} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PickRow({
  pick, canPlay, playing, onPlay,
}: { pick: PunditPick; canPlay: boolean; playing: number | null; onPlay: (s: number) => void }) {
  const other = pick.picked === pick.fighter_a ? pick.fighter_b : pick.fighter_a;
  const at = pick.video_seconds;
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <span
        className={`w-4 shrink-0 text-center font-bold ${pick.correct === null ? "text-zinc-600" : pick.correct ? "text-emerald-500" : "text-[#d33a2c]"}`}
        aria-label={pick.correct === null ? "not fought yet" : pick.correct ? "right" : "wrong"}
      >
        {pick.correct === null ? "·" : pick.correct ? "✓" : "✗"}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold text-white">{lastName(pick.picked)}</span>
        <span className="italic text-zinc-500" style={RUNDOWN}> over {lastName(other)}</span>
      </span>
      {/* play the video above from the moment they make this call */}
      {canPlay && at !== null && (
        <DotLink label={mmss(at)} active={playing === at} onClick={() => onPlay(at)} />
      )}
    </li>
  );
}
