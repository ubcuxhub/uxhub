"use client";
import { useEffect, useRef } from "react";
import { snapScroll } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl, paintRise, RISE } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";
import { scheduler } from "@/features/marketing/event-pages/uxathon-2027/lib/scheduler";

/**
 * In-page jumps: the nav and the page cut to one solid colour, then the destination card rises
 * up over it exactly like the hero card on first load (from low on the screen, blurred, settling
 * on the same spring; see RISE). Its photo and colours are never faded. As it lands the cover
 * clears, and once it's nearly gone the nav re-forms over the finished page.
 */
export function PageTransition() {
  const coverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cover = coverRef.current!;
    let motion: ReturnType<typeof scheduler> | undefined;
    // the section lifted above the cover, and the card inside it that actually moves
    let rising: { scene: HTMLElement; card: HTMLElement; position: boolean } | undefined;

    const paintCover = (o: number) => {
      const v = cl(o);
      cover.style.opacity = v.toFixed(3);
      cover.toggleAttribute("data-active", v > 0);
    };
    // Strip the slide styles so the section renders exactly as it does at rest.
    const release = () => {
      if (!rising) return;
      rising.scene.classList.remove("rising");
      if (rising.position) rising.scene.style.removeProperty("position");
      rising.card.style.removeProperty("translate");
      rising.card.style.removeProperty("filter");
      rising = undefined;
    };
    const cancel = () => {
      motion?.dispose();
      motion = undefined;
      release();
    };

    const go = (id: string) => {
      const tgt = document.getElementById(id);
      if (!tgt) return;
      const coverStart = Number(cover.style.opacity) || 0;
      cancel();
      const isCard = tgt.classList.contains("card");
      const isAnchor = tgt.classList.contains("uanchor");
      const destination = () => {
        if (id === "top") return 0;
        const offset = isAnchor ? 0 : isCard ? (innerWidth >= 1100 ? 92 : 84) : 72;
        const targetTop = tgt.getBoundingClientRect().top + scrollY - offset;
        return cl(targetTop, 0, document.documentElement.scrollHeight - innerHeight);
      };
      const land = (y: number) => {
        scrollTo({ top: y, behavior: "instant" });
        snapScroll();
        history.replaceState(null, "", "#" + id);
        // move focus for screen readers to the section itself: focusing the tiny anchor of a pinned
        // section drew a small square focus ring on phones
        const f = tgt.classList.contains("uanchor") ? (tgt.closest<HTMLElement>("section") ?? tgt) : tgt;
        f.setAttribute("tabindex", "-1");
        f.focus({ preventScroll: true });
      };
      const initialY = destination();
      if (prefersReducedMotion() || Math.abs(initialY - scrollY) < 1) {
        paintCover(0);
        land(initialY);
        return;
      }

      const seq = scheduler();
      motion = seq;
      dispatchEvent(new Event("nav:hide"));

      // 1. Cut: the page goes to one solid colour almost at once.
      const stopFrost = seq.spring(
        coverStart,
        1,
        (o) => {
          paintCover(o);
          if (o < 0.995) return;
          stopFrost();
          paintCover(1);
          land(destination());

          // 2. The destination card rises over it like the hero card on first load. Pinned
          //    sections are reached through a tiny anchor, so lift the section it sits in and
          //    move its visible card (the sticky stage), never the anchor itself.
          const scene = tgt.closest<HTMLElement>("section") ?? tgt;
          const card = scene.querySelector<HTMLElement>("#hcard, .uxa-st, .ucta-st") ?? scene;
          const position = getComputedStyle(scene).position === "static";
          if (position) scene.style.position = "relative";
          scene.classList.add("rising");
          rising = { scene, card, position };
          let clearing = false;
          // hand the section back only when both the slide and the cover are done
          let pending = 2;
          const finish = () => {
            if (--pending) return;
            release();
            motion = undefined;
          };
          const slide = (p: number) => {
            if (rising?.card !== card) return;
            paintRise(card, p);
            if (clearing || p > 0.1) return;
            clearing = true;
            // 3. As it lands the cover clears; the nav forms once it's nearly gone, so the
            //    frosted nav picks up the final page behind it and never shifts tone.
            let navShown = false;
            seq.spring(
              1,
              0,
              (o) => {
                paintCover(o);
                if (!navShown && o < 0.08) {
                  navShown = true;
                  dispatchEvent(new Event("nav:show"));
                }
              },
              {
                k: 500,
                c: 46,
                done: () => {
                  paintCover(0);
                  if (!navShown) dispatchEvent(new Event("nav:show"));
                  finish();
                },
              },
            );
          };
          slide(1);
          seq.spring(1, 0, slide, {
            ...RISE.spring,
            done: () => {
              slide(0);
              finish();
            },
          });
        },
        { k: 1400, c: 75 },
      );
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.altKey || e.shiftKey || e.metaKey || e.ctrlKey) return;
      const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]');
      if (!a || a.classList.contains("skip")) return;
      const id = a.getAttribute("href")!.slice(1);
      if (!id || !document.getElementById(id)) return;
      e.preventDefault();
      go(id);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      cancel();
      paintCover(0);
      dispatchEvent(new Event("nav:show"));
    };
  }, []);

  return <div id="veil" ref={coverRef} aria-hidden="true" />;
}
