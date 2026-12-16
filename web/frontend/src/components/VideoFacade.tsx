import { ImageOr } from "./NoImage";

/** A YouTube video that decorates the page as its thumbnail and only becomes
 *  a real player when tapped. The thumbnail is a plain image from YouTube's
 *  image servers (no API call, no database call); the player, about a
 *  megabyte of YouTube's code each, loads only for the one being watched.
 *
 *  Controlled: `start` is the second to play from, null = show the thumbnail.
 *  A new `start` reloads the player at that moment (a pick's timestamp). */
export function VideoFacade({
  videoId, title, start, onPlay, className = "",
}: { videoId: string; title: string; start: number | null; onPlay: (s: number) => void; className?: string }) {
  return (
    <div className={`relative aspect-video w-full overflow-hidden bg-zinc-950 ${className}`}>
      {start !== null ? (
        <iframe
          key={start}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&start=${start}`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="absolute inset-0 h-full w-full"
        />
      ) : (
        <button
          type="button"
          onClick={() => onPlay(0)}
          className="group absolute inset-0 block h-full w-full cursor-pointer"
          aria-label={`Play: ${title}`}
        >
          <ImageOr
            src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-black/25 transition-colors group-hover:bg-black/45" />
          {/* same play button as the homepage video carousel */}
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d33a2c] text-white shadow-lg transition-transform group-hover:scale-110">
              ▶
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
