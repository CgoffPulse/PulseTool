import Image from 'next/image';

const VIDEO_EXT = /\.(mp4|m4v|mov|webm)(?:[?#]|$)/i;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif)(?:[?#]|$)/i;
const VIDEO_TYPES = new Set(['reel', 'video']);

function httpUrl(ref: string): string | null {
  try {
    const u = new URL(ref);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * One piece of creative. Images skip the optimizer because signed Storage URLs
 * expire and vary by host. Image or video is read from the file extension in
 * the URL. A ref that is not an http(s) URL (a Drive id, a DAM path, or a
 * Storage file that could not be signed) renders a neutral placeholder.
 */
export function Creative({ url, contentType }: { url: string; contentType: string }) {
  const src = httpUrl(url);
  if (!src) {
    return (
      <div className="flex aspect-[4/5] w-full items-center justify-center rounded-md bg-charcoal/5 text-xs text-charcoal/60">
        Preview coming soon
      </div>
    );
  }
  const isVideo = VIDEO_EXT.test(src) || (!IMAGE_EXT.test(src) && VIDEO_TYPES.has(contentType));
  if (isVideo) {
    return (
      <video
        className="aspect-[4/5] w-full rounded-md bg-charcoal object-cover"
        src={src}
        controls
        playsInline
        preload="metadata"
      />
    );
  }
  return (
    <div className="relative aspect-[4/5] w-full overflow-hidden rounded-md bg-charcoal/5">
      <Image
        src={src}
        alt=""
        fill
        unoptimized
        sizes="(min-width: 768px) 14vw, 100vw"
        className="object-cover"
      />
    </div>
  );
}
