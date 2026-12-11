import type { ImgHTMLAttributes } from "react";
import { ImageOr } from "./NoImage";

// No scraped poster, or the stored link went dead (ufc.com rotates its CDN
// paths): the shared blurred SF. placeholder instead.
export function EventPoster({
    src,
    ...rest
}: { src: string | null } & Omit<ImgHTMLAttributes<HTMLImageElement>, "src">) {
    return <ImageOr src={src} {...rest} />;
}
