"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { LOADER_HTML, PRE_PAINT_SCRIPT } from "@/features/marketing/event-pages/uxathon-2027/lib/loader-markup";
import { playLoader } from "@/features/marketing/event-pages/uxathon-2027/lib/loader";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";

/**
 * The loading animation, on every visit (their root layout inlined it; here it lives in the page).
 * An effect plays it (`lib/loader.js`, which fires `loader:reveal` for the hero and removes its
 * markup when it ends) and undoes everything on unmount.
 *
 * The hero waits under it in its start state, the `entering` class on the page's root. On a full
 * load the server renders the markup, so it covers the first paint, and the inline script adds the
 * class as the HTML is parsed. On a client navigation React builds the page on the client, where an
 * inline script never runs, so the layout effect adds the class before the first paint instead. The
 * script is `text/plain` there: React warns about any executable `<script>` it creates (the
 * pattern in `ForceLightTheme`).
 */
export function Loader({ finalDate }: { finalDate: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const wrap = ref.current!;
    // A play that ended removed the markup; if React kept this DOM (a page it hid and showed
    // again), put it back so this visit plays too.
    if (!wrap.querySelector("#loader")) wrap.innerHTML = LOADER_HTML;
    const root = wrap.parentElement!;
    if (!prefersReducedMotion()) root.classList.add("entering");
    // useHeroEntrance drops the class when the hero starts; this covers leaving before it does.
    return () => root.classList.remove("entering");
  }, []);

  useEffect(() => playLoader(finalDate), [finalDate]);

  return (
    <>
      <div ref={ref} dangerouslySetInnerHTML={{ __html: LOADER_HTML }} suppressHydrationWarning />
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: PRE_PAINT_SCRIPT }}
      />
    </>
  );
}
