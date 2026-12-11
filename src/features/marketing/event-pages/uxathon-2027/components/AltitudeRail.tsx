"use client";
import { useEffect, useRef } from "react";
import { box, onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { cl, lerp, ss } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";

/**
 * Right-edge altitude rail. The marker tracks page progress and counts metres between
 * sections; the rail shows only while scrolling and hides 450ms after scrolling stops.
 */
export function AltitudeRail() {
  const railRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const altRef = useRef<HTMLElement>(null);
  const placeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const els = [railRef.current!, markRef.current!],
      mark = markRef.current!,
      altEl = altRef.current!,
      placeEl = placeRef.current!;
    const secs = [...document.querySelectorAll<HTMLElement>("main section[data-alt]")];

    let idleT = 0;
    const onScroll = () => {
      els.forEach((r) => r.classList.remove("idle"));
      clearTimeout(idleT);
      idleT = window.setTimeout(() => els.forEach((r) => r.classList.add("idle")), 450);
    };
    addEventListener("scroll", onScroll, { passive: true });

    let shownAlt = "",
      shownPlace = "";
    const unsub = onFrame(({ sy, H, moved }) => {
      if (!moved) return;
      const c = sy + H * 0.5,
        mids = secs.map((s) => {
          const b = box(s);
          return b.top + b.height / 2;
        });
      let a = 0,
        b = 0,
        t = 0;
      if (c >= mids[mids.length - 1]) a = b = mids.length - 1;
      else if (c > mids[0])
        for (let i = 0; i < mids.length - 1; i++)
          if (c >= mids[i] && c < mids[i + 1]) {
            a = i;
            b = i + 1;
            t = ss((c - mids[i]) / (mids[i + 1] - mids[i]));
            break;
          }
      const alt = Math.round(lerp(+secs[a].dataset.alt!, +secs[b].dataset.alt!, t) / 10) * 10;
      // text changes force a re-layout, so only write when it actually changes
      const altText = alt.toLocaleString("en-US") + " m";
      if (altText !== shownAlt) altEl.textContent = shownAlt = altText;
      const place = (t > 0.5 ? secs[b] : secs[a]).dataset.place!;
      if (place !== shownPlace) placeEl.textContent = shownPlace = place;
      const doc = document.documentElement.scrollHeight - H;
      mark.style.transform = `translateY(${(cl(sy / doc) * (H - 192) + 96).toFixed(1)}px) translateY(-50%)`;
    });

    return () => {
      unsub();
      removeEventListener("scroll", onScroll);
      clearTimeout(idleT);
    };
  }, []);

  return (
    <>
      <div className="rail idle" ref={railRef} aria-hidden="true" />
      <div className="mark idle" id="mark" ref={markRef} aria-hidden="true">
        <p>
          <b id="alt" ref={altRef}>
            0 m
          </b>
          <span id="place" ref={placeRef}>
            Trailhead
          </span>
        </p>
      </div>
    </>
  );
}
