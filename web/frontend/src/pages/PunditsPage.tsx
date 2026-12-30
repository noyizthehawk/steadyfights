import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPundits, type PunditHub, type PunditVideo } from "../api";
import { Avatar } from "../components/Avatar";
import { VideoFacade } from "../components/VideoFacade";
import { lastName } from "../components/BoutBrainRecord";
import { DotLink } from "../components/DotLink";

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };

/** "W3" / "L2": the current run of right or wrong picks. */
export function Streak({ n }: { n: number }) {
  if (n === 0) return null;
  const up = n > 0;
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${up ? "bg-emerald-500/15 text-emerald-400" : "bg-[#d33a2c]/15 text-[#ff7a6b]"}`}
      title={up ? `${n} right in a row` : `${-n} wrong in a row`}
    >
      {up ? "W" : "L"}{Math.abs(n)}
    </span>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-3 border-l-2 border-[#d33a2c] pl-2 text-[11px] uppercase text-white" style={DISPLAY}>
      {children}
    </div>
  );
}

/** The pundit hub: the league table down the left on desktop; what the
 *  pundits say together and their latest videos on the right. */
export default function PunditsPage() {
  const [hub, setHub] = useState<PunditHub | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getPundits().then(setHub).catch((e) => setError(e instanceof Error ? e.message : "Could not load pundits"));
  }, []);

  return (
    <div className="page text-left" style={{ maxWidth: "72rem" }}>
      <h1 className="mb-1 text-2xl text-white" style={DISPLAY}>Pundits</h1>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="text-sm italic text-zinc-400" style={RUNDOWN}>
          Every pick from their prediction videos, graded.
        </div>
        <DotLink to="/become-a-pundit" label="Make prediction videos? Get your page" />
      </div>

      {error && <p className="error">{error}</p>}

      {hub && (
        <div className="grid gap-8 lg:grid-cols-[22rem_1fr] lg:items-start">
          <aside className="lg:sticky lg:top-20">
            <SectionTitle>The table</SectionTitle>
            <Table hub={hub} />
          </aside>

          <main className="min-w-0 space-y-8">
            <Consensus hub={hub} />
            {hub.next_card && <NextCard card={hub.next_card} />}
            {hub.burned.length > 0 && <Burned rows={hub.burned} />}
            {hub.recent_videos.length > 0 && (
              <section>
                <SectionTitle>Latest videos</SectionTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  {hub.recent_videos.map((v) => <VideoCard key={`${v.pundit_id}-${v.video_id}`} v={v} />)}
                </div>
              </section>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

function Table({ hub }: { hub: PunditHub }) {
  if (hub.pundits.length === 0) return <p className="text-zinc-500">No pundits tracked yet.</p>;
  return (
    <>
      <ol className="m-0 list-none space-y-2 p-0">
        {hub.pundits.map((p, i) => (
          <li key={p.id}>
            <Link
              to={`/pundits/${p.id}`}
              className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-black p-2.5 transition-colors hover:border-zinc-600"
            >
              <span className="w-5 text-center text-xs text-zinc-500" style={DISPLAY}>{i + 1}</span>
              <Avatar url={p.avatar_url} name={p.username} size={34} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-white">{p.username}</span>
                  <Streak n={p.streak} />
                </div>
                <div className="mt-0.5 truncate text-[11px] italic text-zinc-500" style={RUNDOWN}>
                  {p.correct} of {p.settled} right · {p.cards} cards
                </div>
              </div>
              <div className="shrink-0 text-base leading-none text-white tabular-nums" style={DISPLAY}>
                {p.winrate === null ? "—" : p.winrate}
                {p.winrate !== null && <span className="text-[#d33a2c]">%</span>}
              </div>
            </Link>
          </li>
        ))}
      </ol>
      <div className="mt-3 text-[11px] italic text-zinc-500" style={RUNDOWN}>
        Ranked like the leaderboard: everyone starts on 5 of 10, so a hot week can't beat a long run.
      </div>
    </>
  );
}

function Stat({ value, label, sub }: { value: number | null; label: string; sub: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-black p-3 sm:p-4">
      <div className="text-xl sm:text-2xl leading-none text-white tabular-nums" style={DISPLAY}>
        {value === null ? "—" : value}
        {value !== null && <span className="text-[#d33a2c]">%</span>}
      </div>
      <div className="mt-2 text-xs text-zinc-300">{label}</div>
      <div className="mt-0.5 text-[11px] italic text-zinc-500" style={RUNDOWN}>{sub}</div>
    </div>
  );
}

function Consensus({ hub }: { hub: PunditHub }) {
  const c = hub.consensus;
  return (
    <section>
      <SectionTitle>Pundit consensus</SectionTitle>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat value={c.pooled_rate} label="Average pundit" sub={`${c.pooled} picks graded`} />
        <Stat value={c.majority_rate} label="When most agree" sub={c.majority ? `${c.majority} fights` : "Not enough overlap yet"} />
        <Stat value={c.unanimous_rate} label="When all agree" sub={c.unanimous ? `${c.unanimous} fights` : "Not enough overlap yet"} />
      </div>
    </section>
  );
}

/** The split on each fight of the next card: a bar per fight, the side most
 *  pundits are on in red. */
function NextCard({ card }: { card: NonNullable<PunditHub["next_card"]> }) {
  return (
    <section>
      <SectionTitle>Next card: {card.event_title}</SectionTitle>
      <ul className="m-0 list-none divide-y divide-zinc-900 overflow-hidden rounded-xl border border-zinc-800 bg-black p-0">
        {card.fights.map((f) => {
          const total = f.a + f.b;
          const aPct = total ? (100 * f.a) / total : 50;
          const lead = f.a === f.b ? null : f.a > f.b ? "a" : "b";
          return (
            <li key={f.fight_id} className="px-3 py-2.5">
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                <span className={lead === "a" ? "font-semibold text-white" : "text-zinc-400"}>
                  {lastName(f.fighter_a)} <span className="text-xs tabular-nums text-zinc-500">{f.a}</span>
                </span>
                <span className={lead === "b" ? "font-semibold text-white" : "text-zinc-400"}>
                  <span className="text-xs tabular-nums text-zinc-500">{f.b}</span> {lastName(f.fighter_b)}
                </span>
              </div>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div className={lead === "a" ? "bg-[#d33a2c]" : "bg-zinc-600"} style={{ width: `${aPct}%` }} />
                <div className={lead === "b" ? "bg-[#d33a2c]" : "bg-zinc-600"} style={{ width: `${100 - aPct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Burned({ rows }: { rows: PunditHub["burned"] }) {
  return (
    <section>
      <SectionTitle>Pundits got burned</SectionTitle>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {rows.map((b) => (
          <li key={b.fight_id} className="rounded-xl border border-zinc-800 bg-black p-3">
            <div className="text-sm">
              <span className="font-semibold text-white">{lastName(b.winner)}</span>
              <span className="italic text-zinc-500" style={RUNDOWN}> beat {lastName(b.picked)}</span>
            </div>
            <div className="mt-1 text-[11px] italic text-zinc-500" style={RUNDOWN}>
              {b.for} of {b.total} pundits had {lastName(b.picked)} · {b.event_title}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function VideoCard({ v }: { v: PunditVideo }) {
  const [start, setStart] = useState<number | null>(null);
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
      <VideoFacade videoId={v.video_id} title={`${v.username}: ${v.event_title}`} start={start} onPlay={setStart} />
      <Link to={`/pundits/${v.pundit_id}`} className="flex items-center gap-2.5 p-3 hover:bg-zinc-950">
        <Avatar url={v.avatar_url} name={v.username} size={26} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white">{v.username}</div>
          <div className="truncate text-[11px] italic text-zinc-500" style={RUNDOWN}>{v.event_title}</div>
        </div>
        <div className="shrink-0 text-xs text-white tabular-nums" style={DISPLAY}>
          {v.settled ? `${v.correct}/${v.settled}` : `${v.picks} picks`}
        </div>
      </Link>
    </div>
  );
}
