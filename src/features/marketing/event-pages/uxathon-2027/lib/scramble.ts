// Sci-fi "decoding" text for the small mono labels: characters cycle through random glyphs and
// settle left to right. Pure functions; callers drive them from the shared frame loop and write
// the result only when it changes.

const GLYPHS = "0123456789ABCDEFHJKLMNPRSTUVXYZ#%+/";
const DIGITS = "0123456789";

/** One random glyph, stable within ~1/18 s so the noise flickers instead of boiling. */
function glyph(i: number, now: number, set: string) {
  const tick = Math.floor(now / 55);
  const h = Math.sin(i * 127.1 + tick * 311.7) * 43758.5453;
  return set[Math.floor((h - Math.floor(h)) * set.length)];
}

/**
 * `text` as it looks `p` (0..1) of the way through decoding: settled characters on the left,
 * random glyphs on the right. Spaces and punctuation stay put so the shape reads early.
 * Digits scramble only to digits, so numbers keep their width.
 */
export function scrambled(text: string, p: number, now: number) {
  if (p >= 1) return text;
  if (p <= 0) return "";
  const settled = Math.floor(p * p * text.length);
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (i < settled || /[\s,.:+%-]/.test(ch)) out += ch;
    else out += glyph(i, now, /\d/.test(ch) ? DIGITS : GLYPHS);
  }
  return out;
}

/** Writes text only when it differs from what is shown (text changes cost a layout). */
export function put(el: HTMLElement | null | undefined, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}
