import { useEffect, useState } from "react";
import { getDreamShowcase, type CareerStage, type ShowcaseFight, type StageMeta } from "../api";
import { ImageOr } from "./NoImage";
import { ResultCard } from "./ResultCard";
import { DotLink } from "./DotLink";
import { lastName } from "./BoutBrainRecord";

const DISPLAY = { fontFamily: "var(--font-display)" };
const RUNDOWN = { fontFamily: "var(--font-rundown)" };

// same colour per stage as the Dream fights picker
const STAGE_COLOUR: Record<CareerStage, string> = {
  Early: "#60a5fa",
  Prime: "#d33a2c",
  Late: "#4ade80",
};

/** "Prime 11–15 · age 26": which version of the fighter, the years it covers
 *  and how old they were then (averaged over that stage's fights). Some fans
 *  think in years, some in ages, so both. */
function Stage({ meta }: { meta: StageMeta }) {
  const years = meta.span.replace(/\b\d{2}(\d{2})\b/g, "$1");
  return (
    <span className="whitespace-nowrap">
      <span className="font-semibold not-italic" style={{ color: STAGE_COLOUR[meta.stage] }}>{meta.stage}</span>
      <span className="text-zinc-400"> {years}</span>
      <span className="text-zinc-500"> · age {Math.round(meta.avg_age)}</span>
    </span>
  );
}

/** The homepage's dream fights: preset matchups, each fighter at a named
 *  career stage (always shown), with Bout
 *  Brain's call already made, to show the feature off. Tap one to open the
 *  full result; booking your own lives on the Bout Brain page. */
export function DreamShowcase() {
  const [fights, setFights] = useState<ShowcaseFight[]>([]);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    getDreamShowcase().then(setFights).catch(() => setFights([]));
  }, []);

  if (fights.length === 0) return null;
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black text-left">
      <div className="px-4 pb-1 pt-3 text-[11px] italic text-zinc-400" style={RUNDOWN}>
        Any two fighters, any point in their careers. Who wins?
      </div>
      <ul className="m-0 list-none p-0">
        {fights.map((f, i) => {
          const isOpen = open === i;
          return (
            <li key={`${f.fighter_a}|${f.stage_a.stage}|${f.fighter_b}|${f.stage_b.stage}`} className="border-t border-zinc-900 first:border-t-0">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : i)}
                aria-expanded={isOpen}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-zinc-950"
              >
                <span className="flex shrink-0 -space-x-2">
                  <ImageOr src={f.img_a} alt={f.fighter_a} className="h-8 w-8 rounded-full object-cover object-top ring-2 ring-black" />
                  <ImageOr src={f.img_b} alt={f.fighter_b} className="h-8 w-8 rounded-full object-cover object-top ring-2 ring-black" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[10px] uppercase leading-snug text-white" style={DISPLAY}>
                    {lastName(f.fighter_a)} <span className="text-zinc-600">vs</span> {lastName(f.fighter_b)}
                  </span>
                  {/* wraps onto two lines rather than cutting off on narrow screens */}
                  <span className="mt-1 flex flex-wrap gap-x-1.5 text-[11px] italic leading-snug text-zinc-400" style={RUNDOWN}>
                    <Stage meta={f.stage_a} /> <span className="text-zinc-600">vs</span> <Stage meta={f.stage_b} />
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] italic text-zinc-500" style={RUNDOWN}>
                    Bout Brain: <span className="not-italic font-semibold text-zinc-200">{lastName(f.pick)}</span>, {Math.round(f.confidence)}% sure
                  </span>
                </span>
                {/* the app's dot: grey at rest, red with its ring when open */}
                <span
                  aria-hidden
                  className={`h-2 w-2 shrink-0 rounded-full transition-colors ${isOpen ? "bg-[#d33a2c]" : "bg-zinc-600"}`}
                  style={isOpen ? { boxShadow: "0 0 0 3px #d33a2c33" } : undefined}
                />
              </button>
              {isOpen && (
                <div className="px-3 pb-3 [&>div]:mt-0">
                  <ResultCard result={f} showStyles={false} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex justify-end border-t border-zinc-900 px-4 py-3">
        <DotLink to="/predictor" label="Book your own" />
      </div>
    </div>
  );
}
