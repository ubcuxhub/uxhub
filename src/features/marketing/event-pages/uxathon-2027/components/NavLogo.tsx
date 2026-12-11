"use client";
import { useEffect, useRef } from "react";
import { LOGO_PATH } from "./Logo";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl, spring } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";

// Eyes sit in the solid body of the mark (viewBox units).
const MID_X = 188;
const MID_Y = 166; // high in the face, like the reference character
const SPREAD = 31; // each eye's distance from the middle
const EYE_W = 40;
const EYE_H = 72;
const RANGE_X = 12; // how far the gaze can travel
const RANGE_Y = 12;

/**
 * The nav's UX Hub mark with two eyes set high in the face, after the reference character: the
 * eyes follow the cursor (or glance around on their own on touch screens), squash as they turn sideways,
 * blink every few seconds, and blink awake whenever the nav re-forms after a page change.
 */
export function NavLogo() {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current!;
    const eyes = [...svg.querySelectorAll<SVGRectElement>(".eye")];
    const st = { x: 0, y: 0, vx: 0, vy: 0, open: 1 };

    const draw = () => {
      const ax = Math.abs(st.x);
      // turning sideways: the eyes draw closer and narrow, like a ball rotating
      const spread = SPREAD * (1 - 0.16 * ax);
      const sx = 1 - 0.24 * ax;
      const sy = Math.max(0.1, st.open) * (1 - 0.08 * Math.abs(st.y));
      eyes.forEach((eye, i) => {
        const cx = MID_X + (i ? spread : -spread) + st.x * RANGE_X;
        const cy = MID_Y + st.y * RANGE_Y;
        eye.setAttribute(
          "transform",
          `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`,
        );
      });
    };
    draw();
    if (prefersReducedMotion()) return;

    let stopX: (() => void) | null = null,
      stopY: (() => void) | null = null,
      stopBlink: (() => void) | null = null;
    const timers = new Set<number>();
    const after = (ms: number, fn: () => void) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };

    // gaze: a quick, slightly overshooting dart, like an eye
    const lookAt = (x: number, y: number) => {
      x = cl(x, -1, 1);
      y = cl(y, -1, 1);
      if (Math.abs(x - st.x) < 0.03 && Math.abs(y - st.y) < 0.03) return;
      stopX?.();
      stopY?.();
      const o = { k: 340, c: 24 };
      stopX = spring(st.x, x, (v, vel) => ((st.x = v), (st.vx = vel), draw()), { ...o, velocity: st.vx });
      stopY = spring(st.y, y, (v, vel) => ((st.y = v), (st.vy = vel), draw()), { ...o, velocity: st.vy });
    };

    // blink: shut fast, spring back open
    let blinking = false;
    const blink = (twice = false) => {
      if (blinking || document.hidden) return;
      blinking = true;
      stopBlink?.();
      stopBlink = spring(st.open, 0, (v) => ((st.open = v), draw()), {
        k: 1400,
        c: 60,
        done: () => {
          stopBlink = spring(0, 1, (v) => ((st.open = v), draw()), {
            k: 420,
            c: 26,
            done: () => {
              blinking = false;
              if (twice) after(90, () => blink());
            },
          });
        },
      });
    };
    const scheduleBlink = () =>
      after(2400 + Math.random() * 3200, () => {
        blink(Math.random() < 0.22);
        scheduleBlink();
      });
    scheduleBlink();

    // pointer: the eyes lock onto the cursor wherever it is on the page, turning fully once
    // it's a short way off, and return to the middle when it leaves the window
    let hasMouse = false;
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      hasMouse = true;
      const r = svg.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 120);
      lookAt((dx / d) * reach, (dy / d) * reach);
    };
    const onLeave = () => lookAt(0, 0);
    addEventListener("pointermove", onPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    // idle (touch screens only, where there is no cursor): glance somewhere, then settle back
    const GLANCES: [number, number][] = [[0.8, -0.6], [-0.8, -0.4], [0.7, 0.5], [-0.6, 0.6], [0.9, 0], [-0.9, 0]];
    const scheduleGlance = () =>
      after(3000 + Math.random() * 3500, () => {
        if (!document.hidden && !hasMouse) {
          const [x, y] = GLANCES[(Math.random() * GLANCES.length) | 0];
          lookAt(x, y);
          after(900 + Math.random() * 900, () => !hasMouse && lookAt(0, 0));
        }
        scheduleGlance();
      });
    scheduleGlance();

    // waking up: when the nav re-forms after a page change, blink as it appears
    const onShow = () => after(260, () => blink());
    addEventListener("nav:show", onShow);

    return () => {
      removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      removeEventListener("nav:show", onShow);
      timers.forEach(clearTimeout);
      stopX?.();
      stopY?.();
      stopBlink?.();
    };
  }, []);

  return (
    <svg className="navmark" ref={svgRef} viewBox="0 0 375 372" aria-hidden="true">
      <path fill="currentColor" d={LOGO_PATH} />
      {[0, 1].map((i) => (
        <rect
          key={i}
          className="eye"
          x={-EYE_W / 2}
          y={-EYE_H / 2}
          width={EYE_W}
          height={EYE_H}
          rx={EYE_W / 2}
        />
      ))}
    </svg>
  );
}
