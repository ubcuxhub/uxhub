"use client";
import { useEffect, useRef, useState } from "react";
import { LOADER_HTML, PRE_PAINT_SCRIPT } from "@/features/marketing/event-pages/uxathon-2027/lib/loader-markup";
import { playLoader } from "@/features/marketing/event-pages/uxathon-2027/lib/loader";

const WRAP_ID = "ux-loader";

/**
 * The loading animation, once per browser session and only on a full page load (their root layout
 * inlined it; here it lives in the page). The server renders its markup so it covers the first paint,
 * then the pre-paint script removes it if this session has seen it. Once hydrated, an effect plays
 * it (`lib/loader.js`, which fires `loader:reveal` for the hero) and undoes everything on unmount.
 *
 * On a soft navigation there is no markup at all: React builds the page on the client, where the
 * inline script never runs, so nothing would remove it, and the hero would wait for a loader that
 * never plays. The script is `text/plain` there, as in `ForceLightTheme`.
 */
export function Loader({ finalDate }: { finalDate: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Server, and hydrating a full load: the markup (the DOM keeps whatever the script left).
  // A client navigation: the server's wrapper isn't in the document, so none.
  const [markup] = useState(() =>
    typeof document === "undefined" || document.getElementById(WRAP_ID) ? LOADER_HTML : "",
  );

  useEffect(() => {
    if (!ref.current?.querySelector("#loader")) return;
    return playLoader(finalDate);
  }, [finalDate]);

  return (
    <>
      <div id={WRAP_ID} ref={ref} dangerouslySetInnerHTML={{ __html: markup }} suppressHydrationWarning />
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: PRE_PAINT_SCRIPT }}
      />
    </>
  );
}
