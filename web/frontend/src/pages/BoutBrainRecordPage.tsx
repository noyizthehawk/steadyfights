import { useEffect, useMemo, useState } from "react";
import { getBoutBrainPicks, type BoutBrainEvent, type BoutBrainPicks, type ScoreBand } from "../api";
import { DotLink } from "../components/DotLink";
import { inWords } from "../components/BoutBrainRecord";

/** Every pick in Bout Brain's record: past fights it never trained on.
 *
 *  iOS-style structure in the app's own language: one hero number in a card,
 *  the method behind an (i) sheet instead of spread down the page, a tab
 *  switch between the confidence bands and the events, and grouped lists by
 *  month. Black bordered cards, pixel headings, rundown captions, red dots. Misses are shown like everything else; that's the point. */

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };
const RED = "#d33a2c";
/** the app's card: black, hairline zinc border */
const CELL = "border border-zinc-800 bg-black";

type Tab = "overview" | "picks";

export default function BoutBrainRecordPage() {
  const [data, setData] = useState<BoutBrainPicks | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [infoOpen, setInfoOpen] = useState(false);
  // the newest event starts open so the list shows a card straight away
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    getBoutBrainPicks()
      .then((d) => {
        setData(d);
        if (d.by_event[0]) setOpen(new Set([key(d.by_event[0])]));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"));
  }, []);

  const toggle = (k: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  // events grouped under month headers, newest first (by_event is already sorted)
  const months = useMemo(() => {
    const groups: { label: string; events: BoutBrainEvent[] }[] = [];
    for (const ev of data?.by_event ?? []) {
      const label = new Date(ev.date + "T00:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.events.push(ev);
      else groups.push({ label, events: [ev] });
    }
    return groups;
  }, [data]);

  const fmt = (n: number) => n.toLocaleString();
  const right = data ? data.by_event.reduce((s, e) => s + e.correct, 0) : 0;
  const headline = data ? data.confident.accuracy ?? data.accuracy : 0;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 text-left">
      <DotLink to="/predictor" label="Bout Brain" />
      <h1>The record</h1>
      {error && <p className="error">{error}</p>}
      {!data && !error && <div className="text-sm text-zinc-500">Loading…</div>}

      {data && (
        <>
          {/* hero: one number, the overall rate under it, the method behind (i) */}
          <section className={`relative mt-6 rounded-xl ${CELL} p-5`}>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              aria-label="How this record is scored"
              className="absolute right-4 top-4 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-zinc-700 text-[12px] italic text-zinc-400 transition-colors hover:border-[#d33a2c] hover:text-white"
              style={RUNDOWN}
            >
              i
            </button>
            <div className="text-4xl leading-none text-white tabular-nums" style={DISPLAY}>
              {headline}
              <span style={{ color: RED }}>%</span>
            </div>
            <div className="mt-3 text-base italic text-zinc-200" style={RUNDOWN}>
              {data.confident.accuracy !== null ? (
                <>
                  When Bout Brain is confident, it's right{" "}
                  <span className="font-semibold not-italic text-emerald-400">{inWords(data.confident.accuracy)}</span>.
                </>
              ) : (
                `${fmt(right)} of ${fmt(data.fights)} correct`
              )}
            </div>
            {data.confident.accuracy !== null && (
              <div className="mt-1 text-sm text-zinc-400">
                {data.accuracy}% on every pick, {fmt(data.fights)} fights
              </div>
            )}
          </section>

          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "overview", label: "Overview" },
              { value: "picks", label: "Every pick" },
            ]}
          />

          {tab === "overview" ? (
            <>
              <Group title="Confidence" footer="The surer it is, the more often it's right.">
                {data.bands
                  .filter((b) => b.accuracy !== null)
                  .slice()
                  .reverse()
                  .map((b) => (
                    <BandRow key={b.label} band={b} />
                  ))}
              </Group>
              <Group title="At a glance">
                <StatRow label="Fights called" value={fmt(data.fights)} />
                <StatRow label="Events" value={fmt(data.events)} />
                <StatRow label="Confident picks (70+)" value={fmt(data.confident.fights)} />
                <StatRow label="Fights it learned from" value={fmt(data.trained_on)} />
              </Group>
            </>
          ) : (
            months.map((m) => (
              <Group key={m.label} title={m.label}>
                {m.events.map((ev) => (
                  <EventRow key={key(ev)} ev={ev} open={open.has(key(ev))} onToggle={() => toggle(key(ev))} />
                ))}
              </Group>
            ))
          )}

          {infoOpen && <InfoSheet data={data} onClose={() => setInfoOpen(false)} />}
        </>
      )}
    </div>
  );
}

const key = (e: BoutBrainEvent) => `${e.event}|${e.date}`;

/** iOS segmented control: a grey track with a raised pill on the choice. */
function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div role="tablist" className={`mt-6 flex rounded-xl ${CELL} p-1`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold transition-colors duration-200 ${
              on ? "bg-zinc-900 text-white" : "text-zinc-500 hover:text-zinc-200"
            }`}
          >
            {/* the app's dot marks the open tab */}
            <span
              aria-hidden
              className="block h-2 w-2 rounded-full transition-all duration-200"
              style={{ background: on ? RED : "rgba(255,255,255,.2)", boxShadow: on ? "0 0 0 3px #d33a2c33" : "none" }}
            />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Inset grouped list: small caps header, rounded cell block, optional footer. */
function Group({ title, footer, children }: { title: string; footer?: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="mb-2.5 border-l-2 border-[#d33a2c] pl-3 text-[11px] uppercase leading-relaxed text-white" style={DISPLAY}>
        {title}
      </h3>
      <ul className={`m-0 list-none overflow-hidden rounded-xl ${CELL} p-0 [&>li+li]:border-t [&>li+li]:border-zinc-900`}>
        {children}
      </ul>
      {footer && (
        <p className="m-0 mt-2 px-1 text-xs italic text-zinc-500" style={RUNDOWN}>
          {footer}
        </p>
      )}
    </section>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-center justify-between px-4 py-3 text-sm">
      <span className="text-zinc-300">{label}</span>
      <span className="font-semibold tabular-nums text-white">{value}</span>
    </li>
  );
}

/** "70-79" -> "70s", "80+" stays: no dashes in the copy. */
const bandName = (label: string) => (label.includes("+") ? label : `${label.split("-")[0]}s`);

/** Below this many picks a band's rate is shown, but dimmed as thin. */
const SMALL_SAMPLE = 30;

function BandRow({ band }: { band: ScoreBand }) {
  const acc = band.accuracy!;
  const thin = band.picks < SMALL_SAMPLE;
  return (
    <li
      className="grid grid-cols-[3rem_1fr_3rem] items-center gap-3 px-4 py-3"
      title={`Score ${bandName(band.label)}: right ${band.correct} of ${band.picks} times${thin ? " (small sample)" : ""}`}
    >
      <span className="font-mono text-xs tabular-nums text-zinc-400">{bandName(band.label)}</span>
      {/* 0 to 100 capsule; the hairline at 50 is a coin flip */}
      <span className="relative block h-2 overflow-hidden rounded-full bg-zinc-900">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${bandColour(acc)} ${thin ? "opacity-50" : ""}`}
          style={{ width: `${acc}%` }}
        />
        <span className="absolute inset-y-0 left-1/2 w-px bg-black/60" />
      </span>
      <span className="text-right text-sm font-bold tabular-nums text-zinc-100">{Math.round(acc)}%</span>
    </li>
  );
}

function bandColour(accuracy: number): string {
  if (accuracy >= 75) return "bg-emerald-500";
  if (accuracy >= 65) return "bg-lime-500";
  if (accuracy >= 55) return "bg-amber-500";
  return "bg-zinc-500";
}

/** Small progress ring, filled by the card's hit rate; green once it beats a coin flip. */
function Ring({ rate }: { rate: number }) {
  const r = 11;
  const c = 2 * Math.PI * r;
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" className="shrink-0 -rotate-90" aria-hidden>
      <circle cx="14" cy="14" r={r} fill="none" strokeWidth="3.5" className="stroke-zinc-900" />
      <circle
        cx="14"
        cy="14"
        r={r}
        fill="none"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${(rate / 100) * c} ${c}`}
        className={rate > 50 ? "stroke-emerald-500" : "stroke-zinc-500"}
      />
    </svg>
  );
}

function EventRow({ ev, open, onToggle }: { ev: BoutBrainEvent; open: boolean; onToggle: () => void }) {
  const rate = Math.round((ev.correct / ev.fights) * 100);
  const day = new Date(ev.date + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="group/dot flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-950"
      >
        <Ring rate={rate} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-zinc-100">{ev.event}</div>
          <div className="text-xs italic text-zinc-500" style={RUNDOWN}>
            {day}
          </div>
        </div>
        <span className={`shrink-0 text-sm font-bold tabular-nums ${rate > 50 ? "text-emerald-400" : "text-zinc-400"}`}>
          {ev.correct}/{ev.fights}
        </span>
        <Dot open={open} />
      </button>

      {open && (
        <ul className="m-0 list-none space-y-1.5 border-t border-zinc-900 bg-zinc-950 px-3 py-3">
          {ev.picks.map((p, i) => {
            const other = p.pick === p.fighter_a ? p.fighter_b : p.fighter_a;
            return (
              <li
                key={i}
                className="flex items-center gap-3 rounded-lg bg-zinc-900 px-3 py-2.5"
                title={`Picked ${p.pick} (${p.confidence}% sure), ${p.winner} won`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white">{p.pick}</div>
                  <div className="truncate text-xs italic text-zinc-500" style={RUNDOWN}>
                    over {other}, {p.confidence}% sure
                  </div>
                </div>
                <span
                  className={`w-4 shrink-0 text-center text-sm font-bold ${p.correct ? "text-emerald-500" : "text-[#d33a2c]"}`}
                  aria-label={p.correct ? "right" : "wrong"}
                >
                  {p.correct ? "✓" : "✗"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** The app's dot: quiet when shut, red with its ring when open. */
function Dot({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden
      className="block h-2.5 w-2.5 shrink-0 rounded-full transition-all duration-200 group-hover/dot:scale-110"
      style={{ background: open ? RED : "rgba(255,255,255,.25)", boxShadow: open ? "0 0 0 4px #d33a2c33" : "none" }}
    />
  );
}

/** The method, in a sheet: bottom sheet on phones, centred card on wider screens. */
function InfoSheet({ data, onClose }: { data: BoutBrainPicks; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const month = (d: string) =>
    new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const fmt = (n: number) => n.toLocaleString();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="How this record is scored"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-t-2xl ${CELL} px-5 pb-8 pt-3 sm:rounded-xl sm:pb-6`}
      >
        <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-zinc-700 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h3 className="m-0 border-l-2 border-[#d33a2c] pl-3 text-[11px] uppercase leading-relaxed text-white" style={DISPLAY}>
            How this is scored
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-sm font-semibold"
            style={{ color: RED, ...RUNDOWN }}
          >
            Done
          </button>
        </div>
        <div className="space-y-3 text-sm italic leading-relaxed text-zinc-400" style={RUNDOWN}>
          <p className="m-0">
            Every decided fight from {month(data.from)} to {month(data.to)}. Bout Brain learned only from the{" "}
            {fmt(data.trained_on)} fights before these, so each pick was made blind.
          </p>
          <p className="m-0">
            Nothing is hand picked. Draws and no contests are left out; misses are not. The confidence rows add up
            to the whole record.
          </p>
          <p className="m-0">
            "Confident" means a score of 70 or more: how sure Bout Brain was of its pick before the fight.
          </p>
        </div>
      </div>
    </div>
  );
}
