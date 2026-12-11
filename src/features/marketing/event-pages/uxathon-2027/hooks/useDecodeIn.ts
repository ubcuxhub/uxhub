import { useEffect, type RefObject } from "react";
import { onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";
import { put, scrambled } from "@/features/marketing/event-pages/uxathon-2027/lib/scramble";

/**
 * Mono labels matching `selector` inside `root` decode in (random glyphs settling left to right),
 * one after another, each time `gate` becomes visible: on screen and, since scroll scenes fade
 * their text in, at least half opaque. Reduced motion leaves them as they are.
 */
export function useDecodeIn(root: RefObject<HTMLElement | null>, selector: string, gate: string) {
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const box = root.current!;
    const gateEl = box.querySelector<HTMLElement>(gate)!;
    const items = [...box.querySelectorAll<HTMLElement>(selector)].map((el) => ({ el, text: el.textContent ?? "" }));
    if (!items.length || !gateEl) return;
    items.forEach((it) => put(it.el, "")); // hidden until the first decode
    let unsub: (() => void) | null = null,
      shown = false,
      start = -1,
      last = 0;
    const tick = ({ now }: { now: number }) => {
      // the scene writes the gate's opacity inline each frame; reading it costs no style recalc
      const op = parseFloat(gateEl.style.opacity || "0");
      if (!shown && op >= 0.5) {
        shown = true;
        start = now;
      } else if (shown && op < 0.1) {
        shown = false; // faded out again: decode afresh next time
        start = -1;
        items.forEach((it) => put(it.el, ""));
      }
      if (start < 0 || now - last < 55) return;
      last = now;
      const t = (now - start) / 1000;
      items.forEach((it, i) => put(it.el, scrambled(it.text, cl((t - i * 0.12) / 0.55), now)));
    };
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) unsub ??= onFrame(tick);
      else if (unsub) {
        unsub();
        unsub = null;
      }
    });
    io.observe(gateEl);
    return () => {
      io.disconnect();
      unsub?.();
      items.forEach((it) => put(it.el, it.text));
    };
  }, [root, selector, gate]);
}
