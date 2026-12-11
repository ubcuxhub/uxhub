"use client";
import { useEffect, useRef } from "react";
import { box, onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";

/**
 * Fixed 4-layer blur at the bottom edge. It steps aside for the hero photograph,
 * pinned scenes' captions and progress bars, and the footer.
 */
export function ProgressiveBlur() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const hero = document.getElementById("hcard");
    const footer = document.querySelector("footer")!;
    const stages = [...document.querySelectorAll<HTMLElement>(".uxa-st, .ucta-st")];
    let off = false;
    return onFrame(({ H, y, moved }) => {
      if (!moved) return;
      const bh = el.offsetHeight;
      const hb = hero ? box(hero) : null;
      const fb = box(footer);
      let next = (hb ? hb.top + hb.height - y : 0) > H - bh || fb.top - y < H;
      if (!next)
        for (const st of stages) {
          // stages are sticky, so measure them live, but only when their scene is on screen
          const sec = box(st.parentElement!);
          if (sec.top - y > H || sec.top + sec.height - y < 0) continue;
          const r = st.getBoundingClientRect();
          if (r.top < H - bh && r.bottom > H - bh && r.bottom < H + bh * 1.5) {
            next = true;
            break;
          }
        }
      if (next !== off) {
        off = next;
        el.classList.toggle("off", off);
      }
    });
  }, []);
  return (
    <div className="pblur" ref={ref} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
