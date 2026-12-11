import { useEffect, type RefObject } from "react";
import { onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";
import { put, scrambled } from "@/features/marketing/event-pages/uxathon-2027/lib/scramble";

const pad = (n: number) => String(n).padStart(2, "0");
/** Time left until `closes` (ms): the event's application close. */
export function countdown(now: number, closes: number) {
  const s = Math.max(0, Math.floor((closes - now) / 1000));
  if (!s) return "Closed";
  const d = Math.floor(s / 86400);
  return `${d}d ${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)} left`;
}

/**
 * The Apply card's mono readouts are live. Each time the card comes on screen every `[data-roll]`
 * value spins through random characters (digits stay digits) and settles on the real one, one
 * after another. While it stays on screen the countdown ticks, each changed digit spinning
 * briefly before it lands, and now and then one readout re-rolls. Reduced motion: real values,
 * the countdown still ticks.
 */
export function useClimbReadouts(root: RefObject<HTMLElement | null>, closes: number | null) {
  useEffect(() => {
    const st = root.current!;
    const rolls = [...st.querySelectorAll<HTMLElement>("[data-roll]")].map((el, i) => ({
      el,
      text: el.dataset.roll!,
      at: 0.05 + i * 0.09,
      again: -1, // time of a later re-roll
    }));
    // no deadline: no countdown (the card drops it)
    const clock = closes === null ? null : st.querySelector<HTMLElement>("[data-countdown]");
    const left = (now: number) => (closes === null ? "" : countdown(now, closes));

    if (prefersReducedMotion()) {
      rolls.forEach((r) => put(r.el, r.text));
      const id = setInterval(() => put(clock, left(Date.now())), 1000);
      put(clock, left(Date.now()));
      return () => clearInterval(id);
    }

    let start = 0,
      last = 0,
      shown = "",
      nextGlitch = 0,
      unsub: (() => void) | null = null;
    const settleAt: number[] = []; // per countdown character: spin until this time

    const tick = ({ now }: { now: number }) => {
      if (now - last < 50) return; // ~20 text updates a second
      last = now;
      const t = (now - start) / 1000;

      // arrival: everything rolls in; later, one readout at a time re-rolls
      if (t > nextGlitch) {
        const r = rolls[Math.floor(Math.random() * rolls.length)];
        if (r) r.again = t;
        nextGlitch = t + 4 + Math.random() * 4;
      }
      for (const r of rolls) {
        const p = r.again >= 0 ? cl((t - r.again) / 0.6) : cl((t - r.at) / 0.9);
        put(r.el, scrambled(r.text, p, now));
        if (r.again >= 0 && p >= 1) r.again = -1;
      }

      // the countdown: rolls in like the rest, then each changed digit spins for a moment
      const real = left(Date.now());
      for (let i = 0; i < real.length; i++) if (real[i] !== shown[i]) settleAt[i] = t + 0.22;
      shown = real;
      const intro = cl((t - 0.5) / 0.9);
      let out = "";
      for (let i = 0; i < real.length; i++) {
        const spinning = intro < 1 || t < (settleAt[i] ?? 0);
        out += spinning && /\d/.test(real[i]) ? scrambled(real[i], intro < 1 ? (i / real.length < intro ? 1 : 0.5) : 0.5, now + i * 97) : real[i];
      }
      put(clock, intro > 0 ? out : "");
    };

    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !unsub) {
          start = performance.now();
          shown = "";
          nextGlitch = 3 + Math.random() * 3;
          rolls.forEach((r) => {
            r.again = -1;
            put(r.el, "");
          });
          unsub = onFrame(tick);
        } else if (!e.isIntersecting && unsub) {
          unsub();
          unsub = null;
        }
      },
      { threshold: 0.3 },
    );
    io.observe(st);
    return () => {
      io.disconnect();
      unsub?.();
    };
  }, [root, closes]);
}
