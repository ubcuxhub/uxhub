"use client";
import { useEffect, type RefObject } from "react";
import { box, onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";

/** Photo layer drifts against scroll, relative to its card. `speed` = prototype's data-par. */
export function useParallax(ref: RefObject<HTMLElement | null>, speed: number | undefined) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !speed) return;
    const card = el.parentElement!;
    return onFrame(({ H, y, reduce, moved }) => {
      if (reduce || !moved) return;
      const b = box(card),
        top = b.top - y;
      if (top + b.height < 0 || top > H) return;
      el.style.transform = `translate3d(0,${((top + b.height / 2 - H / 2) * -speed).toFixed(1)}px,0)`;
    });
  }, [ref, speed]);
}
