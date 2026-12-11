"use client";
import { useRef, type CSSProperties } from "react";
import { ApplyButton } from "../ApplyButton";
import { PhotoCard } from "../PhotoCard";
import { TextLink } from "../TextLink";
import { useHeroEntrance } from "@/features/marketing/event-pages/uxathon-2027/hooks/useHeroEntrance";
import { JUDGE_LOGOS } from "@/features/marketing/event-pages/uxathon-2027/lib/content";
import type { Deadline } from "@/features/marketing/event-pages/uxathon-2027/lib/event-data";
import type { PublicEventAction } from "@/features/events/lib/public-event-action";

/** Each word in its own span so the entrance can bring them into focus one by one. */
function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\s+)/).map((w, i) => (!w ? null : /^\s+$/.test(w) ? w : <span key={i} className="w8">{w}</span>))}
    </>
  );
}

export function Hero({ action, deadline }: { action: PublicEventAction; deadline: Deadline | null }) {
  const cardRef = useRef<HTMLElement>(null);
  const stmtRef = useRef<HTMLParagraphElement>(null);
  useHeroEntrance(cardRef, stmtRef);

  return (
    <section className="hero" id="top" data-alt="0" data-place="Trailhead" data-name="Overview">
      <PhotoCard
        as="div"
        className="hcard"
        id="hcard"
        ref={cardRef}
        photo={{
          photo: "sky",
          alt: "A grassy hill under a blue sky with white clouds",
          position: "center bottom",
          sizes: "max(100vw, 1100px, calc(183svh - 150px))",
          parallax: 0.05,
          priority: true,
          ripple: true,
          driftClouds: true,
        }}
      >
        <div className="hin">
          <p className="pre">UBC UX Hub presents</p>
          <h1>
            <span>UXathon</span> <span>2027</span>
          </h1>
          <p className="stmt" id="hh" ref={stmtRef}>
            <Words text="Solve a real design brief and pitch it to " />
            <span className="nb">
              <Words text="industry judges " />
              <span className="jl" role="img" aria-label="Logos of the judges' companies: W, TSB Communications and ICBC">
                {JUDGE_LOGOS.map((src) => (
                  <span key={src} style={{ "--img": `url(${src})` } as CSSProperties} />
                ))}
              </span>
            </span>
            <Words text=" in 24 hours" />
          </p>
          <div className="hact">
            <ApplyButton action={action} />
            <TextLink href="#about" arrow="↓">
              See what you get
            </TextLink>
          </div>
          {deadline && (
          <p className="lead">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="12" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M1.5 6.5h13M5 1v3M11 1v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            <span>
              {deadline.lead} <b>{deadline.short}</b> <span className="t">at {deadline.time} PT</span>
            </span>
          </p>
          )}
        </div>
      </PhotoCard>
    </section>
  );
}
