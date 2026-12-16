import { Link } from "react-router-dom";

/** A link in the app's dot language, with its label underneath: a quiet dot
 *  at rest that fills red with the soft ring on hover / keyboard focus. Used
 *  wherever a plain text link or an arrow would be (My events, Every pick,
 *  back to Bout Brain, Watch). The padding is the hit area.
 *
 *  One of: `to` (in-app route), `href` (outside link, new tab) or `onClick`
 *  (an action on the page, e.g. open a video). `active` holds the red dot on,
 *  for a toggle that is open. */
export function DotLink({
  to, href, onClick, label, active = false,
}: { to?: string; href?: string; onClick?: () => void; label: string; active?: boolean }) {
  const cls = "group/dot -m-2 inline-flex cursor-pointer flex-col items-center gap-1.5 bg-transparent p-2 outline-none";
  const body = (
    <>
      <span
        aria-hidden
        className={`block h-2.5 w-2.5 rounded-full transition-all duration-200 group-hover/dot:scale-110 group-hover/dot:bg-[#d33a2c] group-hover/dot:shadow-[0_0_0_4px_#d33a2c33] group-focus-visible/dot:bg-[#d33a2c] group-focus-visible/dot:shadow-[0_0_0_4px_#d33a2c33] ${
          active ? "bg-[#d33a2c] shadow-[0_0_0_4px_#d33a2c33]" : "bg-white/25"
        }`}
      />
      <span
        className={`text-[11px] italic leading-none transition-colors group-hover/dot:text-zinc-200 group-focus-visible/dot:text-zinc-200 ${active ? "text-zinc-200" : "text-zinc-500"}`}
        style={{ fontFamily: "var(--font-rundown)" }}
      >
        {label}
      </span>
    </>
  );
  if (to) return <Link to={to} className={cls}>{body}</Link>;
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{body}</a>;
  return <button type="button" onClick={onClick} aria-pressed={active} className={`${cls} border-0`}>{body}</button>;
}
