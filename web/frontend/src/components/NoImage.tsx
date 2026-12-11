import { useState, type ImgHTMLAttributes } from "react";

/** What any missing picture becomes: a soft, blurred grey "SF." on dark
 *  zinc. One look for posters, headshots, news and video thumbs, so a gap
 *  reads as part of the design instead of a broken box.
 *
 *  Drawn as an SVG so the mark scales with whatever box the caller sizes
 *  (a 56px headshot circle or a full poster) and the blur scales with it. */
export function NoImage({ className = "", label }: { className?: string; label?: string }) {
  return (
    <div
      className={`relative overflow-hidden bg-[radial-gradient(ellipse_at_center,#27272a_0%,#111113_75%)] ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
        <defs>
          <filter id="sf-noimage-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
        </defs>
        <text
          x="50"
          y="50"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="26"
          fill="#52525b"
          filter="url(#sf-noimage-blur)"
          style={{ fontFamily: "var(--font-display)" }}
        >
          SF.
        </text>
      </svg>
    </div>
  );
}

/** An <img> that falls back to NoImage when there's no src or it fails to
 *  load (scraped CDN links go dead). The fallback takes the same className,
 *  so it fills the same box, circle or tile. */
export function ImageOr({
  src,
  alt,
  className = "",
  ...rest
}: { src: string | null | undefined } & Omit<ImgHTMLAttributes<HTMLImageElement>, "src">) {
  // remember which src failed, so a new src gets its own try
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <NoImage className={className} label={alt || undefined} />;
  return <img {...rest} src={src} alt={alt} className={className} onError={() => setFailed(src)} />;
}
