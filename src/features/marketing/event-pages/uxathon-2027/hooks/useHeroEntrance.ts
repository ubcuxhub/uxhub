"use client";
import { useEffect, type RefObject } from "react";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl, paintRise, RISE } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";
import { scheduler } from "@/features/marketing/event-pages/uxathon-2027/lib/scheduler";
import { markHeroEntrance } from "@/features/marketing/event-pages/uxathon-2027/lib/entrance";

/**
 * Hero entrance: the card slides up blurred and settles, the statement comes into focus word by
 * word up to "industry judges", the judges' logos roll out one by one from beside "judges", then
 * "in 24 hours", then the actions and deadline underneath.
 * The start state is painted by `html.entering` (inline script in layout) before hydration;
 * this hook copies it onto inline styles, drops the class, and runs the springs.
 */
export function useHeroEntrance(cardRef: RefObject<HTMLElement | null>, stmtRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const html = document.documentElement;
    // While the loading animation plays, hold the hero in its start state; begin when it reveals.
    const loading = !!document.getElementById("loader") && html.dataset.loader !== "revealed" && html.dataset.loader !== "done";
    if (!loading) return run();
    let cleanup: (() => void) | undefined;
    const go = () => (cleanup = run());
    document.addEventListener("loader:reveal", go, { once: true });
    return () => {
      document.removeEventListener("loader:reveal", go);
      cleanup?.();
    };

    function run(): (() => void) | undefined {
      const card = cardRef.current!,
        stmt = stmtRef.current!;
      // the pre-paint start state sits on the page's root, never on <html> (see components/Loader.tsx)
      const root = card.closest<HTMLElement>(".uxathon-2027") ?? html;
      if (prefersReducedMotion()) {
        root.classList.remove("entering");
        return;
      }
      const s = scheduler();
      const pre0 = stmt.previousElementSibling!.previousElementSibling as HTMLElement; // "UBC UX Hub presents"
      const h1 = stmt.previousElementSibling as HTMLElement;
      const hact = stmt.nextElementSibling as HTMLElement;
      const lead = hact.nextElementSibling as HTMLElement | null; // the deadline; absent without one
      const ws = [...stmt.querySelectorAll<HTMLElement>(".w8")];
      const jl = [...stmt.querySelectorAll<HTMLElement>(".jl span")];

      ws.forEach((w) => {
        w.style.opacity = "0";
        w.style.filter = "blur(8px)";
      });
      [pre0, h1, hact, lead, ...jl].forEach((el) => el && (el.style.opacity = "0"));
      paintRise(card, 1);
      root.classList.remove("entering");
      markHeroEntrance(); // the nav rolls in after

      // text resolves out of a blur, like a camera finding focus
      const blurIn = (el: HTMLElement, d: number) =>
        s.after(d, () =>
          s.spring(
            0,
            1,
            (p) => {
              const q = cl(p);
              el.style.opacity = cl(p * 1.2).toFixed(3);
              el.style.filter = q < 0.995 ? `blur(${((1 - q) * 10).toFixed(1)}px)` : "";
              el.style.transform = `translateY(${((1 - p) * 12).toFixed(1)}px)`;
            },
            {
              k: 120,
              c: 18,
              done: () => {
                el.style.opacity = "";
                el.style.filter = "";
                el.style.transform = "";
              },
            },
          ),
        );

      const raf = requestAnimationFrame(() =>
        // the same rise every in-page jump uses (RISE in lib/spring)
        s.spring(1, 0, (p) => paintRise(card, p), {
          ...RISE.spring,
          done: () => {
            card.style.translate = "";
            card.style.filter = "";
          },
        }),
      );

      // The statement reads in order: "... industry judges", then the judges' company logos roll
      // out one by one from beside "judges", then "in 24 hours", then everything underneath.
      const logos = stmt.querySelector(".jl")!;
      const before = ws.filter((w) => logos.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_PRECEDING);
      const after = ws.filter((w) => !before.includes(w));
      const WORD = 40; // between words
      const LOGO = 140; // between logos

      blurIn(pre0, 250);
      blurIn(h1, 350);
      before.forEach((w, i) => blurIn(w, 550 + i * WORD));

      // Each logo starts tucked behind "judges" and rolls right into its slot, turning as it goes
      // (rotation = distance / radius, so it reads as rolling rather than sliding).
      const tLogos = 550 + before.length * WORD + 160;
      const SLOT = 1.05; // em between logo centres (1.35em circle + border, overlapped by .5em)
      const RADIUS = 0.775; // em
      jl.forEach((c, i) =>
        s.after(tLogos + i * LOGO, () =>
          s.spring(
            0,
            1,
            (p) => {
              const x = -(i * SLOT + 0.7) * (1 - p);
              const turn = (x / RADIUS) * (180 / Math.PI);
              c.style.opacity = cl(p * 2.5).toFixed(3);
              c.style.transform = `translateX(${x.toFixed(3)}em) rotate(${turn.toFixed(1)}deg)`;
            },
            {
              k: 190,
              c: 19,
              done: () => {
                c.style.transform = "";
                c.style.opacity = "";
              },
            },
          ),
        ),
      );

      const tAfter = tLogos + (jl.length - 1) * LOGO + 260;
      after.forEach((w, i) => blurIn(w, tAfter + i * WORD));
      const tBelow = tAfter + after.length * WORD + 120;
      blurIn(hact, tBelow);
      if (lead) blurIn(lead, tBelow + 110);

      // Every step above runs on animation frames, and a page the browser isn't painting gets
      // none (a background tab, an occluded preview pane): the hero would wait, invisible, in its
      // start state. Timers still fire, so well after the entrance should have ended, put
      // everything at rest. When the springs have finished, this changes nothing.
      s.after(tBelow + 2500, () => {
        s.dispose();
        card.style.translate = "";
        card.style.filter = "";
        [pre0, h1, hact, lead, ...ws, ...jl].forEach((el) => {
          if (!el) return;
          el.style.opacity = "";
          el.style.filter = "";
          el.style.transform = "";
        });
      });

      return () => {
        cancelAnimationFrame(raf);
        s.dispose();
      };
    }
  }, [cardRef, stmtRef]);
}
