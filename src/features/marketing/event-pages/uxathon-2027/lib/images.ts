// Responsive variants built by scripts/optimize-images.mjs (keep widths in sync).
export const PHOTO_WIDTHS = {
  sky: [828, 1280, 1920, 2400],
  forest: [640, 1125],
  ridge: [640, 1125],
  glacier: [640, 1125],
  summit: [640, 1125],
  trail: [640, 1125],
  "about-1": [828, 1600, 2400],
  "about-2": [828, 1600, 2400],
  p1: [320, 640],
  p2: [320, 640],
  p3: [320, 640],
  p4: [320, 640],
  p5: [320, 640],
  p6: [320, 640],
  p7: [320, 640],
  p8: [320, 640],
  p9: [320, 640],
} as const;

export type PhotoName = keyof typeof PHOTO_WIDTHS;

/** Fade the moving sky into the original photo at its edges and above the hill. */
export const HERO_SKY_FADE = { edgeStart: 0.16, edgeEnd: 0.32, horizonStart: 0.54, horizonEnd: 0.65 };

export const srcSet = (name: PhotoName, ext: "avif" | "webp" | "jpg") =>
  PHOTO_WIDTHS[name].map((w) => `/img/opt/${name}-${w}.${ext} ${w}w`).join(", ");

export const fallbackSrc = (name: PhotoName) => {
  const ws = PHOTO_WIDTHS[name];
  return `/img/opt/${name}-${ws[ws.length - 1]}.jpg`;
};
