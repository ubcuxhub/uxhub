import { fallbackSrc, srcSet, type PhotoName } from "@/features/marketing/event-pages/uxathon-2027/lib/images";

type Props = {
  name: PhotoName;
  alt: string;
  /** object-position; replaces the prototype's background-position */
  position?: string;
  sizes?: string;
  /** hero only: load eagerly with high priority. Everything else lazy-loads. */
  priority?: boolean;
  /** load right away (normal priority): for photos that appear the moment the hero is scrolled */
  eager?: boolean;
};

/** Responsive photo (AVIF → WebP → JPEG) that fills its positioned parent like `background-size: cover`. */
export function Photo({ name, alt, position = "center", sizes = "100vw", priority = false, eager = false }: Props) {
  return (
    <picture>
      <source type="image/avif" srcSet={srcSet(name, "avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcSet(name, "webp")} sizes={sizes} />
      <img
        className="fill"
        src={fallbackSrc(name)}
        srcSet={srcSet(name, "jpg")}
        sizes={sizes}
        alt={alt}
        loading={priority || eager ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        style={position === "center" ? undefined : { objectPosition: position }}
      />
    </picture>
  );
}
