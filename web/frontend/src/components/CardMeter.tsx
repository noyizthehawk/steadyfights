import { useEffect, useState } from "react";
import { getCardMeters, type CardMeter as Meter } from "../api";
import { DotLink } from "./DotLink";

/** Bout Brain's read on a whole card, from its picks but without them: the
 *  per-fight picks are the paid product, so this only ever shows totals.
 *
 *  It leads with one thing: how many STRONG picks (70+) the card has, as a
 *  green star badge. A card with none shows nothing, so the meter never talks
 *  a card down. (The server still sends a tier; the site doesn't show it.) */

const GREEN = "#22c55e";
const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };

/** "1 strong pick" / "3 strong picks": a 70+ pick, said the way a fan would. */
const strongPicks = (n: number) => `${n} strong pick${n === 1 ? "" : "s"}`;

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

/** The green circle with a star in it. */
function Star({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: GREEN }}
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="#000">
        <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 5.9 20.6l1.3-6.6L2.3 9.4l6.6-.8z" />
      </svg>
    </span>
  );
}

/** The poster badge: green star + the count, on a dark pill so it reads on
 *  any artwork. Positioned by the caller. Nothing when there are no strong
 *  picks. */
export function CardMeterBadge({ eventId, size = 20, className = "" }: { eventId: number; size?: number; className?: string }) {
  const meter = useMeter(eventId);
  if (!meter || meter.high === 0) return null;
  return (
    <span
      className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative "}inline-flex items-center gap-1 rounded-full bg-black/75 py-0.5 pl-0.5 pr-2 ${className}`}
      title={`${strongPicks(meter.high)} on this card (Bout Brain 70+)`}
      aria-label={`Bout Brain: ${strongPicks(meter.high)} on this card`}
      role="img"
    >
      <Star size={size} />
      <span className="leading-none text-white tabular-nums" style={{ ...DISPLAY, fontSize: Math.round(size * 0.45) }}>
        {meter.high}
      </span>
    </span>
  );
}

/** The count in words, for captions and rows: "★ 3 strong picks". */
export function CardMeterLabel({ eventId, className = "" }: { eventId: number; className?: string }) {
  const meter = useMeter(eventId);
  if (!meter || meter.high === 0) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 not-italic ${className}`}>
      <Star size={12} />
      <span className="font-semibold" style={{ color: GREEN }}>{strongPicks(meter.high)}</span>
    </span>
  );
}

/** The full meter for an event page. */
export function CardMeterPanel({ eventId }: { eventId: number }) {
  const meter = useMeter(eventId);
  const [infoOpen, setInfoOpen] = useState(false);
  if (!meter || meter.rated === 0) return null;

  const share = (n: number) => `${(n / meter.rated) * 100}%`;
  return (
    <section className="mb-6 rounded-xl border border-zinc-800 bg-black p-4 text-left">
      <div className="flex items-center justify-between gap-3">
        <h3
          className="m-0 flex items-center gap-2 text-[11px] uppercase leading-none"
          style={{ ...DISPLAY, color: meter.high > 0 ? GREEN : "#fff" }}
        >
          {meter.high > 0 ? (
            <>
              <Star size={18} />
              {strongPicks(meter.high)}
            </>
          ) : (
            <span className="border-l-2 border-[#d33a2c] pl-3 leading-relaxed">Bout Brain's read</span>
          )}
        </h3>
        {/* the explaining lives behind (i), same as the record page */}
        <button
          type="button"
          onClick={() => setInfoOpen(true)}
          aria-label="What is this?"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-zinc-700 text-[12px] italic text-zinc-400 transition-colors hover:border-[#d33a2c] hover:text-white"
          style={RUNDOWN}
        >
          i
        </button>
      </div>

      {meter.high > 0 && meter.high_record !== null && (
        <div className="mt-3 text-sm italic text-zinc-300" style={RUNDOWN}>
          Bout Brain's strong picks have been right {Math.round(meter.high_record)}% of the time.
        </div>
      )}

      {/* how the card splits: strong (70+), lean (60s), close (under 60) */}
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
        <div className="text-sm font-semibold text-white">
          {meter.high > 0 ? "See which." : "See every pick on this card."}
        </div>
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
        aria-label="What is this?"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl border border-zinc-800 bg-black px-5 pb-8 pt-3 text-left sm:rounded-xl sm:pb-6"
      >
        <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-zinc-700 sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <h3 className="m-0 border-l-2 border-[#d33a2c] pl-3 text-[11px] uppercase leading-relaxed text-white" style={DISPLAY}>
            Strong picks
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
            How many fights on this card Bout Brain is 70% or more sure about. It never shows who it picked; that's
            what the picks are for.
          </div>
          <div>
            Strong means 70 or more, lean is the 60s, close is under 60.
            {meter.high_record !== null && <> Strong picks have been right {Math.round(meter.high_record)}% of the time on fights it never trained on.</>}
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
