import Image from "next/image";
import { PHOTO_SRC, type PhotoName } from "@/features/marketing/event-pages/uxathon-2027/lib/images";

type Props = {
  name: PhotoName;
  alt: string;
  /** object-position; replaces the prototype's background-position */
  position?: string;
  sizes?: string;
  /** hero only: preload with high priority. Everything else lazy-loads. */
  priority?: boolean;
  /** load right away (normal priority): for photos that appear the moment the hero is scrolled */
  eager?: boolean;
};

/** Responsive photo (next/image) that fills its positioned parent like `background-size: cover`. */
export function Photo({ name, alt, position = "center", sizes = "100vw", priority = false, eager = false }: Props) {
  return (
    <Image
      className="fill"
      src={PHOTO_SRC[name]}
      alt={alt}
      fill
      sizes={sizes}
      preload={priority}
      loading={priority ? undefined : eager ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      style={position === "center" ? undefined : { objectPosition: position }}
    />
  );
}
