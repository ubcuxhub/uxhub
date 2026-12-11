// Motion maths shared by every hook. Ported 1:1 from the prototype.

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** smoothstep */
export const ss = (t: number) => t * t * (3 - 2 * t);

export const NAVIGATION_SPRING = { k: 225, c: 23 };

/** The card rise: the hero card on first load, and every in-page jump's destination card. It
 *  starts this far down the screen (vh), blurred by this much (px), and settles on this spring. */
export const RISE = { vh: 70, blur: 10, spring: { k: 120, c: 17 } };
/** Paints one frame of the rise; p runs 1 (low, blurred) to 0 (at rest). */
export function paintRise(el: HTMLElement, p: number) {
  el.style.translate = `0 ${(p * RISE.vh).toFixed(2)}vh`;
  el.style.filter = p > 0.01 ? `blur(${Math.max(0, p * RISE.blur).toFixed(1)}px)` : "";
}

export type SpringOptions = { k?: number; c?: number; velocity?: number; done?: () => void };

/**
 * Damped spring: overshoots a little and settles, like a real object.
 * Calls `f` with position and velocity every frame; returns a stop function.
 */
export function spring(
  from: number, to: number, f: (x: number, velocity: number) => void,
  { k = 170, c = 20, velocity = 0, done }: SpringOptions = {},
) {
  let x = from,
    v = velocity,
    t0 = performance.now(),
    dead = false;
  const step = (t: number) => {
    if (dead) return;
    const dt = Math.min(0.032, (t - t0) / 1000);
    t0 = t;
    // integrate in steps of at most 1/60 s: identical to one step per frame at 60fps and up, and
    // stable when a slow device drops to 30fps (one 32ms step makes stiff springs jitter forever)
    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      v += (-k * (x - to) - c * v) * h;
      x += v * h;
    }
    if (Math.abs(v) < 0.002 && Math.abs(x - to) < 0.0008) {
      f(to, 0);
      done?.();
      return;
    }
    f(x, v);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => {
    dead = true;
  };
}
