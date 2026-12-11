// One requestAnimationFrame loop for every scroll-driven effect, with the prototype's
// smoothed scroll position (`sy` eases toward scrollY). Hooks subscribe with onFrame()
// and write styles straight to the DOM, so React never re-renders per frame.
//
// Performance: `moved` says whether anything a scroll-driven effect depends on changed since
// the last frame (scroll position, the smoothed position, viewport size, or the page's layout).
// Effects that are a pure function of scroll return early when it is false, so a still page
// costs almost nothing. A new subscriber always gets one frame with `moved: true`.
import { lerp } from "./spring";
import { prefersReducedMotion } from "./reduced-motion";

export type Frame = {
  now: number;
  /** seconds since last frame, capped at 33ms */
  dt: number;
  /** real scrollY */
  y: number;
  /** smoothed scrollY */
  sy: number;
  H: number;
  W: number;
  reduce: boolean;
  /** scroll, smoothed scroll, viewport or page layout changed since the previous frame */
  moved: boolean;
};

type Sub = (f: Frame) => void;
const subs = new Set<Sub>();
const fresh = new Set<Sub>();
let running = false;
let listening = false;
let sy = 0;
let lastT = 0;
let reduce = false;
let prev = { y: NaN, sy: NaN, H: NaN, W: NaN };
let layoutDirty = true;
let layoutVersion = 0;

function tick(now: number) {
  const H = innerHeight,
    W = innerWidth,
    y = scrollY,
    dt = Math.min(0.033, (now - lastT) / 1000);
  lastT = now;
  sy = reduce ? y : lerp(sy, y, 0.14);
  if (Math.abs(sy - y) < 0.3) sy = y;
  const moved = layoutDirty || y !== prev.y || sy !== prev.sy || H !== prev.H || W !== prev.W;
  layoutDirty = false;
  prev = { y, sy, H, W };
  const frame: Frame = { now, dt, y, sy, H, W, reduce, moved };
  subs.forEach((fn) => {
    if (fresh.delete(fn) && !moved) fn({ ...frame, moved: true });
    else fn(frame);
  });
  // Nobody left (the page unmounted): stop, so other pages don't tick. onFrame() restarts it.
  if (subs.size) requestAnimationFrame(tick);
  else running = false;
}

function markLayout() {
  layoutDirty = true;
  layoutVersion++;
}

export function onFrame(fn: Sub) {
  subs.add(fn);
  fresh.add(fn);
  if (!running) {
    running = true;
    reduce = prefersReducedMotion();
    sy = scrollY;
    lastT = performance.now();
    layoutDirty = true;
    // Page layout changes (images or fonts arriving, resizes) invalidate measured positions.
    // Set up once: a restarted loop reuses them.
    if (!listening) {
      listening = true;
      new ResizeObserver(markLayout).observe(document.body);
      addEventListener("resize", markLayout);
    }
    requestAnimationFrame(tick);
  }
  return () => {
    subs.delete(fn);
    fresh.delete(fn);
  };
}

/** After a jump (page-change transition), stop the smoothed position from gliding. */
export function snapScroll() {
  sy = scrollY;
}

const boxes = new WeakMap<Element, { v: number; top: number; height: number }>();

/**
 * An element's top (in page coordinates) and height, measured once per layout change rather
 * than every frame. Uses the offset chain, so the element's own transforms never skew it.
 * For in-flow elements (sections, cards); not for sticky or fixed ones.
 */
export function box(el: HTMLElement) {
  let b = boxes.get(el);
  if (!b || b.v !== layoutVersion) {
    let top = 0;
    for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop;
    b = { v: layoutVersion, top, height: el.offsetHeight };
    boxes.set(el, b);
  }
  return b;
}
