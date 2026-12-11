// The page's photos, served from public/ and resized by next/image (replaces the sharp variants).
export const PHOTO_SRC = {
  sky: "/events/uxathon-2027/sky.webp",
  "about-1": "/events/uxathon-2027/about-1.jpg",
  "about-2": "/events/uxathon-2027/about-2.jpg",
} as const;

export type PhotoName = keyof typeof PHOTO_SRC;

/** Fade the moving sky into the original photo at its edges and above the hill. */
export const HERO_SKY_FADE = { edgeStart: 0.16, edgeEnd: 0.32, horizonStart: 0.54, horizonEnd: 0.65 };
