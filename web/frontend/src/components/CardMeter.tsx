import { useEffect, useState } from "react";
import { getCardMeters, type CardMeter as Meter } from "../api";
import { DotLink } from "./DotLink";

/** Bout Brain's read on a whole card, from its picks but without them: the
 *  per-fight picks are the paid product, so this only ever shows totals.
 *
 *  Tiers (set server side, checked on the record's past cards):
 *  high  = 3+ picks at 70 or more            ("High edge")
 *  chaos = 60%+ of picks under 60, the cards it historically does worst on ("Upset watch")
 *  mixed = everything else                   ("Pick your spots") */

const TIERS = {
  // Same numbers, strongest honest reading first: a chaos card is where the
  // upsets live (a selling point to fight fans), not "Bout Brain is lost".
  high: { label: "High edge", colour: "#4ade80", blurb: "Bout Brain has strong reads on this card." },
  mixed: { label: "Pick your spots", colour: "#fbbf24", blurb: "A few reads worth backing. The rest are close calls." },
  chaos: { label: "Upset watch", colour: "#f97316", blurb: "Bout Brain sees upsets on this card. Long shots live here." },
} as const;

const DISPLAY = { fontFamily: "var(--font-display)" };

/** "1 strong pick" / "3 strong picks": a 70+ pick, said the way a fan would. */
const strongPicks = (n: number) => `${n} strong pick${n === 1 ? "" : "s"}`;
const RUNDOWN = { fontFamily: "var(--font-rundown)" };

function useMeter(eventId: number): Meter | null {
  const [meter, setMeter] = useState<Meter | null>(null);
  useEffect(() => {
    getCardMeters()
      .then((m) => setMeter(m[eventId] ?? null))
      // a missing meter is not worth breaking a card over
      .catch(() => setMeter(null));
  }, [eventId]);
  return meter;
}

/** The record page's progress ring, for a card: filled to the card's average
 *  confidence, coloured by tier. No number inside: a bare "57" read like a
 *  rating out of 100, so the meaning goes in words next to it
 *  (CardMeterLabel). Sits on a dark disc so it reads on any poster. Hidden until the card has enough rated bouts for a
 *  verdict. */
export function CardMeterRing({ eventId, size = 30, className = "" }: { eventId: number; size?: number; className?: string }) {
  const meter = useMeter(eventId);
  if (!meter?.tier || meter.average === null) return null;
  const t = TIERS[meter.tier];
  const stroke = size >= 34 ? 3.5 : 3;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  return (
    <span
      // positioned by the caller (absolute on posters); relative otherwise, so
      // the svg inside always has a box to sit in. Never both: with the two
      // classes together "relative" won and the ring fell below the poster.
      className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative "}inline-flex shrink-0 items-center justify-center rounded-full bg-black/70 ${className}`}
      style={{ width: size, height: size }}
      title={`${t.label}: ${meter.average}% average confidence, ${meter.high} pick${meter.high === 1 ? "" : "s"} at 70+`}
      aria-label={`Bout Brain card confidence: ${t.label}, ${meter.average}% average`}
      role="img"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-zinc-800" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(meter.average / 100) * c} ${c}`}
          style={{ stroke: t.colour }}
        />
      </svg>
    </span>
  );
}

/** The tier in plain words, in its colour: "● Upset watch · 1 strong pick". Goes beside the
 *  ring wherever there's room for text (poster captions, Bout Brain rows). */
export function CardMeterLabel({ eventId, className = "" }: { eventId: number; className?: string }) {
  const meter = useMeter(eventId);
  if (!meter?.tier) return null;
  const t = TIERS[meter.tier];
  return (
    <span
      className={`inline-flex items-center gap-1.5 not-italic ${className}`}
      title={`Bout Brain is ${meter.average}% sure on average across this card`}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.colour }} />
      <span className="font-semibold" style={{ color: t.colour }}>{t.label}</span>
      {meter.high > 0 && <span className="text-zinc-400">· {strongPicks(meter.high)}</span>}
    </span>
  );
}

/** The full meter for an event page. */
export function CardMeterPanel({ eventId }: { eventId: number }) {
  const meter = useMeter(eventId);
  const [infoOpen, setInfoOpen] = useState(false);
  if (!meter || meter.average === null) return null;

  if (!meter.tier) {
    return (
      <p className="mb-6 mt-0 text-xs italic text-zinc-500" style={RUNDOWN}>
        Bout Brain will rate this card once five of its fights are set.
      </p>
    );
  }

  const t = TIERS[meter.tier];
  const share = (n: number) => `${(n / meter.rated) * 100}%`;
  return (
    <section className="mb-6 rounded-xl border border-zinc-800 bg-black p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 flex items-center gap-2 text-[11px] uppercase leading-none" style={{ ...DISPLAY, color: t.colour }}>
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: t.colour, boxShadow: `0 0 0 3px ${t.colour}33` }} />
          {t.label}
        </h3>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-zinc-500">
            <span className="text-lg leading-none text-white tabular-nums" style={DISPLAY}>{meter.average}</span>
            <span style={{ color: "#d33a2c" }}>%</span> avg
          </span>
          {/* the explaining lives behind (i), same as the record page */}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            aria-label="What is the card meter?"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-zinc-700 text-[12px] italic text-zinc-400 transition-colors hover:border-[#d33a2c] hover:text-white"
            style={RUNDOWN}
          >
            i
          </button>
        </div>
      </div>

      <p className="m-0 mt-3 text-sm italic text-zinc-300" style={RUNDOWN}>{t.blurb}</p>

      {/* how the card splits across the bands: 70+, 60s, under 60 */}
      <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-zinc-900" aria-hidden>
        <span className="bg-emerald-500" style={{ width: share(meter.high) }} />
        <span className="bg-amber-500" style={{ width: share(meter.mid) }} />
        <span className="bg-zinc-600" style={{ width: share(meter.low) }} />
      </div>
      <div className="mt-2 flex justify-between text-[11px] tabular-nums text-zinc-500">
        <span><span className="font-semibold text-emerald-400">{meter.high}</span> strong</span>
        <span><span className="font-semibold text-amber-400">{meter.mid}</span> lean</span>
        <span><span className="font-semibold text-zinc-300">{meter.low}</span> close</span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <p className="m-0 text-sm font-semibold text-white">
          {meter.high > 0 ? `${strongPicks(meter.high)} on this card. See which.` : "See every pick on this card."}
        </p>
        <DotLink to="/predictor" label="See the picks" />
      </div>

      {infoOpen && <MeterInfo meter={meter} onClose={() => setInfoOpen(false)} />}
    </section>
  );
}

/** Everything the panel used to say in small print, in a sheet: bottom sheet
 *  on phones, centred card on wider screens (same as the record page's). */
function MeterInfo({ meter, onClose }: { meter: Meter; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="What is the card meter?"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl border border-zinc-800 bg-black px-5 pb-8 pt-3 text-left sm:rounded-xl sm:pb-6"
      >
        <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-zinc-700 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h3 className="m-0 border-l-2 border-[#d33a2c] pl-3 text-[11px] uppercase leading-relaxed text-white" style={DISPLAY}>
            The card meter
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-sm font-semibold"
            style={{ color: "#d33a2c", ...RUNDOWN }}
          >
            Done
          </button>
        </div>
        <div className="space-y-3 text-sm italic leading-relaxed text-zinc-400" style={RUNDOWN}>
          <div>
            How sure Bout Brain is across the fights on this card, on average. It never shows who it picked; that's
            what the picks are for.
          </div>
          <div>
            Strong means 70 or more, lean is the 60s, close is under 60.
            {meter.high_record !== null && <> Strong picks have been right {Math.round(meter.high_record)}% of the time on fights it never trained on.</>}
          </div>
          <div>
            High edge: 3 or more strong picks. Upset watch: most fights are close calls. Pick your spots: everything in
            between.
          </div>
          <div>
            {meter.rated} of {meter.total} fights rated.
            {meter.rated < meter.total && " UFC debuts can't be scored until Bout Brain has seen them fight."}
          </div>
        </div>
      </div>
    </div>
  );
}
