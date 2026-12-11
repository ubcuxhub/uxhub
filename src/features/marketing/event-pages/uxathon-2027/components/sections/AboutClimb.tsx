"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import { box, onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { ApplyButton } from "../ApplyButton";
import { useClimbReadouts } from "@/features/marketing/event-pages/uxathon-2027/hooks/useClimbReadouts";
import { useDecodeIn } from "@/features/marketing/event-pages/uxathon-2027/hooks/useDecodeIn";
import { Photo } from "../Photo";
import Image from "next/image";
import type { Deadline } from "@/features/marketing/event-pages/uxathon-2027/lib/event-data";
import type { PublicEventAction } from "@/features/events/lib/public-event-action";

// From the UXathon 2027 posters. The date, the deadline, the 24 hours and the judges are already
// in the hero and on the Apply card, so About only adds what's new: how it works and what you gain.
const EXPECT: [string, string][] = [
  ["Teams", "Collaborate with passionate peers on the design challenge."],
  ["Mentorship", "Designers, researchers and PMs from industry guide you as you work."],
  ["What you gain", "Build your portfolio, grow your network, sharpen your UX/UI skills and compete for prizes."],
];

// Event sponsors. Each logo's height evens out how heavy it looks: the long wordmarks are drawn
// shorter than the stacked Alumni Council mark (equal area, not equal height).
const SPONSORS: { name: string; src: string; w: number; h: number }[] = [
  { name: "Lovable", src: "/events/uxathon-2027/logos/sponsor-lovable.png", w: 880, h: 26 },
  { name: "UBC Student Alumni Council", src: "/events/uxathon-2027/logos/sponsor-ubc-sac.png", w: 342, h: 42 },
  { name: "ElevenLabs", src: "/events/uxathon-2027/logos/sponsor-elevenlabs.png", w: 1234, h: 22 },
];

/** A mono label that decodes in: screen readers get the plain text, the moving copy is visual only. */
function Dec({ children }: { children: string }) {
  return (
    <span className="mono lab">
      <span className="sr-only">{children}</span>
      <span className="dec" aria-hidden="true">
        {children}
      </span>
    </span>
  );
}

const cl = (v: number) => Math.min(1, Math.max(0, v));
const ez = (t: number) => 1 - Math.pow(1 - cl(t), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Rect = { x: number; y: number; w: number; h: number };

/** Scale everything up a little on screens bigger than a laptop. */
function useScale(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current!;
    const set = () => el.style.setProperty("--k", Math.max(1, Math.min(innerWidth / 1440, innerHeight / 860, 1.8)).toFixed(3));
    set();
    addEventListener("resize", set);
    return () => removeEventListener("resize", set);
  }, [ref]);
}

/** The next card (`cover` px tall) slides over this pinned one: it steps back and darkens underneath. */
function stepBack(st: HTMLElement, dim: HTMLElement, s: number, total: number, H: number, cover: number, reduce: boolean) {
  const cp = reduce ? 0 : cl((s - (total - H - cover)) / cover);
  st.style.transform = cp > 0 ? `scale(${(1 - 0.08 * cp).toFixed(4)})` : "";
  dim.style.opacity = (cp * 0.6).toFixed(3);
}

/**
 * About, a pinned card. As it arrives the two photos grow out of their corner cells into the
 * grid and the words settle in. The "Your climb" card then slides over it.
 */
export function About() {
  const ref = useRef<HTMLElement>(null);
  useScale(ref);
  useDecodeIn(ref, ".al .dec", ".al .tx2");

  useEffect(() => {
    const sec = ref.current!;
    const st = sec.querySelector<HTMLElement>(".uxa-st")!;
    const al = sec.querySelector<HTMLElement>(".al")!;
    const txs = [...sec.querySelectorAll<HTMLElement>(".al .tx")];
    const photos = [...sec.querySelectorAll<HTMLElement>(".uph")];
    const dim = sec.querySelector<HTMLElement>(".udim")!;
    const hero = document.getElementById("hcard");
    // a dark sheet over the hero; fading it is far cheaper than a CSS filter on the whole card
    const shade = hero ? document.createElement("div") : null;
    if (hero && shade) {
      shade.className = "hshade";
      hero.appendChild(shade);
    }
    const imgs = photos.map((p) => p.firstElementChild as HTMLElement);
    // Browsers with scroll-driven animations grow the photos in CSS, in step with the scroll itself.
    const cssDriven = typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()");
    if (cssDriven) sec.classList.add("sdt");
    // The photos sit just below the hero: decode them as soon as the page has settled, so the
    // first frames of the slide never wait on a large image.
    const decode = () =>
      sec.querySelectorAll<HTMLImageElement>(".uph img").forEach((img) => img.decode?.().catch(() => {}));
    const idle = (fn: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 400));
    if (document.readyState === "complete") idle(decode);
    else addEventListener("load", () => idle(decode), { once: true });

    let targets: Rect[] | null = null;
    let sx0 = 0.5;
    const measure = (): Rect[] => {
      const sr = st.getBoundingClientRect();
      // the stage may be scaled while the next card covers it; measure in its own pixels
      const k = sr.width / st.offsetWidth || 1;
      return [al.children[0], al.children[3]].map((el) => {
        const b = el.getBoundingClientRect();
        return { x: (b.left - sr.left) / k, y: (b.top - sr.top) / k, w: b.width / k, h: b.height / k };
      });
    };
    // each photo box sits exactly on its grid cell; the motion is transform-only on top of that
    const fit = () => {
      targets = measure();
      sx0 = parseFloat(getComputedStyle(sec).getPropertyValue("--sx0")) || 0.5;
      photos.forEach((p, k) => {
        const T = targets![k];
        Object.assign(p.style, { left: `${T.x}px`, top: `${T.y}px`, width: `${T.w}px`, height: `${T.h}px` });
      });
    };
    // The cells change size whenever the text beside them does (fonts loading, labels decoding
    // in, a resize). Re-fit at once, not on the next scroll frame: the page may be standing still,
    // and a stale photo box would sit over the text.
    const cells = new ResizeObserver(fit);
    [al.children[0], al.children[3]].forEach((c) => cells.observe(c));

    const off = onFrame(({ y, sy, H, moved, reduce }) => {
      if (!moved) return;
      const b = box(sec);
      const s = y - b.top;
      // About slides up over the pinned hero like a card; the hero steps back and darkens
      if (hero && shade && !reduce) {
        const hp = cl((s + H) / H);
        hero.style.scale = hp > 0 ? (1 - 0.08 * hp).toFixed(4) : "";
        shade.style.opacity = (hp * 0.45).toFixed(3);
        // once About fully covers it, stop painting the hero (its moving sky is the costliest layer)
        hero.style.visibility = s >= 0 ? "hidden" : "";
      }
      if (s < -H || s > b.height) return;
      if (!targets) fit();

      // Fallback for browsers without scroll-driven animations. While the card is still sliding, the
      // photos only fade in, already sitting in their corner cells: nothing moves them against the
      // card, so they can't lag behind it. They grow into their quadrants only once the card has
      // pinned, eased by the smoothed scroll so the growth glides instead of stepping.
      if (!cssDriven) {
        const fade = reduce ? 1 : ez((s + H * 0.7) / (H * 0.6));
        const g = reduce ? 1 : ez((sy - b.top) / (H * 0.7));
        const sx = lerp(sx0, 1, g);
        photos.forEach((p, k) => {
          p.style.opacity = fade.toFixed(3);
          p.style.transform = `scaleX(${sx.toFixed(4)})`;
          imgs[k].style.transform = `scaleX(${(1 / sx).toFixed(4)})`;
        });
      }

      // the words settle in once the photos are most of the way there (the card is pinned by now);
      // on phones they're simply there as the card slides up, like the photos
      const phone = innerWidth <= 760;
      const e = reduce || phone ? 1 : cl((s - H * 0.4) / (H * 0.6));
      txs.forEach((t, i) => {
        const d = ez((e - i * 0.15) / 0.7);
        t.style.opacity = String(d);
        t.style.transform = `translateY(${(1 - d) * 16}px)`;
      });
      const next = document.querySelector<HTMLElement>(".ucta");
      stepBack(st, dim, s, b.height, H, next?.offsetHeight || H, reduce);
    });
    return () => {
      off();
      cells.disconnect();
      shade?.remove();
    };
  }, []);

  return (
    <section className="uxa" ref={ref} data-name="About" data-alt="300" data-place="Meadow" aria-labelledby="uxa-h">
      <div className="uxa-st">
        <div className="al">
          <div />
          <div className="tx tx1">
            <div className="t1">
              <Dec>What is UXathon?</Dec>
              <h2 id="uxa-h">Team up and take one design challenge from first idea to final pitch.</h2>
            </div>
            <div className="sponsors">
              <Dec>Sponsors</Dec>
              <ul>
                {SPONSORS.map((sp) => (
                  <li key={sp.name} style={{ "--lh": sp.h } as CSSProperties}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sp.src} alt={sp.name} width={Math.round((sp.w * sp.h) / 160)} height={sp.h} loading="lazy" />
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="tx tx2">
            <Dec>What to expect</Dec>
            <dl className="expect">
              {EXPECT.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div />
        </div>
        {/* sharp, high-resolution photos that drift slowly; the second one's sky moves too */}
        <div className="uph">
          <div className="uimg">
            <div className="ulayer">
              <Photo name="about-1" alt="Snowy peaks above a rocky glacial valley in the sun" position="center 55%" sizes="(max-width: 760px) 100vw, 50vw" eager />
            </div>
          </div>
        </div>
        <div className="uph">
          <div className="uimg">
            <div className="ulayer">
              <Photo name="about-2" alt="A snowy mountain face above a glacial lake" position="center 18%" sizes="(max-width: 760px) 100vw, 50vw" eager />
              {/* wisps of cloud drifting across the sky only (masked off above the ridge) */}
              <div className="usky" aria-hidden="true">
                <i />
                <i />
              </div>
            </div>
          </div>
        </div>
        <div className="udim" />
      </div>
      {/* where a jump to About lands (CSS): on desktop once the photos have grown in */}
      <div className="uanchor" id="about" />
    </section>
  );
}

/** The Apply card: slides up over About, then the footer. */
export function Climb({ action, deadline, startDay }: { action: PublicEventAction; deadline: Deadline | null; startDay: string | null }) {
  const ref = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  useScale(ref);
  useClimbReadouts(stage, deadline?.at ?? null);

  // On phones the card is only as tall as its content; it overlaps About by exactly its own height.
  useEffect(() => {
    const sec = ref.current!;
    const st = sec.querySelector<HTMLElement>(".ucta-st")!;
    const ro = new ResizeObserver(() => sec.style.setProperty("--h", `${st.offsetHeight}px`));
    ro.observe(st);
    return () => ro.disconnect();
  }, []);

  return (
    <section className="ucta" ref={ref} data-name="Apply" data-alt="3000" data-place="Summit" aria-labelledby="ucta-h">
      <div className="ucta-st" ref={stage}>
        <Image
          src="/events/uxathon-2027/summit.webp"
          fill
          sizes="100vw"
          alt="Footprints in the snow leading up a ridge to the summit at dawn"
          loading="lazy"
        />
        {/* a thin strip of trail readouts; their values roll in (aria-hidden: decoration) */}
        <div className="ctop mono" aria-hidden="true">
          <span className="cplace" data-roll="Mountains">
            Mountains
          </span>
          <span className="cstats">
            <span>
              <i>Elev</i>
              <span data-roll="2,610 m">2,610 m</span>
            </span>
            <span>
              <i>Conditions</i>
              <span data-roll="Clear">Clear</span>
            </span>
            <span>
              <i>Trail 001</i>
              <span data-roll="Complete">Complete</span>
            </span>
          </span>
        </div>
        <div className="cbody">
          <h2 id="ucta-h">{startDay ? `Your climb starts ${startDay}.` : "Your climb starts here."}</h2>
          {deadline && (
            <p className="cdead">
              {deadline.lead} {deadline.long} at {deadline.time} PT.
            </p>
          )}
          <div className="crow">
            <ApplyButton action={action} />
            {deadline && (
              <span className="ccount mono" aria-hidden="true">
                <i className="sq" />
                <span data-countdown="" />
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="uanchor" id="apply" style={{ top: 0 }} />
    </section>
  );
}
