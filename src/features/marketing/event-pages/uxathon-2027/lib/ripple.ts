// Water ripples on the photo backgrounds. A tap or click on a photo's card drops a finger into
// still water at that point. Canvases are made lazily on the first tap, released when the photo
// leaves the screen, and at most two WebGL contexts are alive at once.
// Purely additive: listeners are passive and never call preventDefault, so links and buttons work.
import { onFrame } from "./frame";
import { prefersReducedMotion } from "./reduced-motion";
import { Water } from "./water";
import type { RefObject } from "react";
import type { HeroSky } from "@/features/marketing/event-pages/uxathon-2027/hooks/useHeroSky";

type Entry = {
  layer: HTMLElement;
  host: HTMLElement;
  water: Water | null;
  sky?: RefObject<HeroSky | null>;
  activeSky: HeroSky | null;
  unsub: (() => void) | null;
};

const MAX_CONTEXTS = 2;
const entries = new Set<Entry>();
/** live surfaces, least recently used first */
const live: Entry[] = [];
let unsupported = false;
let io: IntersectionObserver | null = null;
let listening = false;

function release(e: Entry) {
  e.unsub?.();
  e.unsub = null;
  e.water?.dispose();
  e.water = null;
  const i = live.indexOf(e);
  if (i >= 0) live.splice(i, 1);
  io?.unobserve(e.layer);
}

function surface(e: Entry): Water | null {
  const sky = e.sky?.current ?? null;
  if (e.water && e.activeSky !== sky) release(e);
  if (e.water?.alive) {
    live.push(...live.splice(live.indexOf(e), 1)); // most recent last
    return e.water;
  }
  if (e.water) release(e);
  const img = e.layer.querySelector("img");
  if (!img || !img.complete || !img.naturalWidth) return null;
  while (live.length >= MAX_CONTEXTS) release(live[0]);
  const w = Water.create(e.layer, img, sky);
  if (!w) {
    unsupported = true; // no WebGL2 / float targets: stay out of the way for good
    return null;
  }
  e.layer.appendChild(w.canvas); // above the photo, below every overlay, gradient and card
  e.water = w;
  e.activeSky = sky;
  live.push(e);
  io ??= new IntersectionObserver((list) => {
    for (const r of list) if (!r.isIntersecting) for (const x of [...live]) if (x.layer === r.target) release(x);
  });
  io.observe(e.layer);
  return w;
}

function splash(x: number, y: number, target: EventTarget | null) {
  if (unsupported || prefersReducedMotion() || !(target instanceof Element) || target.closest("#nav")) return;
  for (const e of entries) {
    if (!e.host.contains(target)) continue;
    const h = e.host.getBoundingClientRect();
    if (x < h.left || x > h.right || y < h.top || y > h.bottom) return;
    const r = e.layer.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const w = surface(e);
    if (!w) return;
    w.drop((x - r.left) / r.width, (y - r.top) / r.height);
    e.unsub ??= onFrame(({ dt }) => {
      if (e.activeSky !== (e.sky?.current ?? null)) {
        release(e);
        return;
      }
      w.frame(dt);
      if (w.still || !w.alive) {
        e.unsub?.();
        e.unsub = null; // render loop stops once the water is still
        if (!w.alive) release(e);
      }
    });
    return;
  }
}

// Mouse and pen: on press, like touching water. Touch: only a real tap, so scrolling never splashes.
let touch: { id: number; x: number; y: number; t: number; target: EventTarget | null } | null = null;
const onDown = (ev: PointerEvent) => {
  if (!ev.isPrimary || ev.button > 0) return;
  if (ev.pointerType === "touch") touch = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: ev.timeStamp, target: ev.target };
  else splash(ev.clientX, ev.clientY, ev.target);
};
const onUp = (ev: PointerEvent) => {
  const t = touch;
  touch = null;
  if (!t || t.id !== ev.pointerId) return;
  if (Math.hypot(ev.clientX - t.x, ev.clientY - t.y) > 10 || ev.timeStamp - t.t > 600) return;
  splash(t.x, t.y, t.target);
};
const onCancel = () => (touch = null);

/** Register a photo layer (the element holding the <img>). `host` is the card whose taps count. */
export function registerRipple(layer: HTMLElement, host: HTMLElement, sky?: RefObject<HeroSky | null>) {
  const e: Entry = { layer, host, water: null, sky, activeSky: null, unsub: null };
  entries.add(e);
  if (!listening) {
    listening = true;
    const o = { passive: true, capture: true };
    addEventListener("pointerdown", onDown, o);
    addEventListener("pointerup", onUp, o);
    addEventListener("pointercancel", onCancel, o);
  }
  return () => {
    release(e);
    entries.delete(e);
  };
}
