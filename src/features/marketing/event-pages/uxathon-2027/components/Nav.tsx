"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { NavLogo } from "./NavLogo";
import { SECTIONS } from "@/features/marketing/event-pages/uxathon-2027/lib/content";
import { box, onFrame } from "@/features/marketing/event-pages/uxathon-2027/lib/frame";
import { prefersReducedMotion } from "@/features/marketing/event-pages/uxathon-2027/lib/reduced-motion";
import { cl, NAVIGATION_SPRING, spring } from "@/features/marketing/event-pages/uxathon-2027/lib/spring";
import { scheduler } from "@/features/marketing/event-pages/uxathon-2027/lib/scheduler";
import { onHeroEntrance } from "@/features/marketing/event-pages/uxathon-2027/lib/entrance";

const FIRST = SECTIONS[0].name;

/** Rendered once and never re-rendered: the letters are swapped imperatively as they roll. */
const CrumbLabel = memo(function CrumbLabel({ ref }: { ref: Ref<HTMLSpanElement> }) {
  return (
    <span id="crumbt" ref={ref}>
      {[...FIRST].map((c, i) => (
        <span key={i}>{c}</span>
      ))}
    </span>
  );
});

const fillLetters = (el: HTMLElement, text: string) =>
  el.replaceChildren(
    ...[...text].map((c) => {
      const s = document.createElement("span");
      s.textContent = c;
      return s;
    }),
  );

export function Nav() {
  const navRef = useRef<HTMLElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const crumbRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<string>(FIRST);


  // Entrance and breadcrumb motion share one spring.
  useEffect(() => {
    const nav = navRef.current!,
      crumb = crumbRef.current!,
      label = labelRef.current!;
    const reduce = prefersReducedMotion();
    const s = scheduler();
    let ready = false,
      cur: string = FIRST,
      stopW: (() => void) | null = null;

    // Resize the crumb itself.
    const resizeTo = (fn: () => void) => {
      const w0 = crumb.getBoundingClientRect().width;
      stopW?.();
      fn();
      crumb.style.width = "";
      const w1 = crumb.getBoundingClientRect().width;
      if (reduce || !ready || Math.abs(w1 - w0) < 1) return;
      crumb.style.width = w0 + "px";
      stopW = s.spring(w0, w1, (x) => (crumb.style.width = x + "px"), {
        ...NAVIGATION_SPRING,
        done: () => (crumb.style.width = ""),
      });
    };

    // letters roll out upward, the new name rolls in from below
    let rollGen = 0;
    const setCrumb = (name: string) => {
      if (name === cur) return;
      cur = name;
      setCurrent(name);
      const gen = ++rollGen;
      if (reduce || !ready) {
        fillLetters(label, name);
        resizeTo(() => {});
        return;
      }
      const old = [...label.children] as HTMLElement[];
      old.forEach((c, i) =>
        s.after(i * 12, () => s.spring(0, -110, (v) => c.style.setProperty("--ry", v.toFixed(1) + "%"), { k: 500, c: 34 })),
      );
      s.after(Math.min(160, old.length * 12 + 70), () => {
        if (gen !== rollGen) return;
        resizeTo(() => fillLetters(label, name));
        ([...label.children] as HTMLElement[]).forEach((c, i) => {
          c.style.setProperty("--ry", "110%");
          s.after(i * 22, () => s.spring(110, 0, (v) => c.style.setProperty("--ry", v.toFixed(1) + "%"), NAVIGATION_SPRING));
        });
      });
    };

    // nav comes in after the hero has started: the pill forms around the items
    const navIn = () => {
      const draw = (p: number) => {
        nav.style.setProperty("--nav-opacity", String(cl(p * 1.5)));
        nav.style.setProperty("--nav-y", `${(p - 1) * 14}px`);
      };
      if (!reduce) draw(0);
      nav.classList.remove("pre");
      if (reduce) {
        ready = true;
        return;
      }
      s.spring(0, 1, draw, {
        ...NAVIGATION_SPRING,
        done: () => {
          nav.style.removeProperty("--nav-y");
          nav.style.removeProperty("--nav-opacity");
          ready = true;
        },
      });
    };
    const offHero = reduce
      ? (navIn(), () => {})
      : onHeroEntrance((t0) => s.after(Math.max(0, 620 - (performance.now() - t0)), navIn));

    // Page changes, as in the reference: the nav cuts away with the old page, then re-forms in
    // two overlapping beats once the new page has settled:
    //   1. the bar opens out of a thin strip (60% wide) to full height and width,
    //   2. the left group (logo, crumb) drops in from above as it fades in,
    // The bar keeps its frosted colour throughout (see globals.css). Styles exist only while
    // `.forming` is on; at rest nothing is added to the nav.
    let hidden = false,
      forming: ReturnType<typeof scheduler> | null = null;
    const FORM_VARS = ["--pill-t", "--pill-l", "--nav-drop", "--nav-drop-o"];
    const pill = (p: number) => {
      nav.style.setProperty("--pill-t", `${(Math.max(0, 1 - (0.14 + 0.86 * p)) * 50).toFixed(2)}%`);
      nav.style.setProperty("--pill-l", `${(Math.max(0, 1 - (0.6 + 0.4 * p)) * 50).toFixed(2)}%`);
    };
    const drop = (q: number) => {
      nav.style.setProperty("--nav-drop", `${((1 - q) * -12).toFixed(2)}px`);
      nav.style.setProperty("--nav-drop-o", cl(q * 1.6).toFixed(3));
    };
    const stopForming = () => {
      forming?.dispose();
      forming = null;
      nav.classList.remove("forming");
      FORM_VARS.forEach((k) => nav.style.removeProperty(k));
    };
    const hideNav = () => {
      if (reduce || !ready || hidden) return;
      stopForming();
      setOpen(false);
      hidden = true;
      nav.classList.add("gone"); // a cut, like the reference: no shrink, no fade
    };
    const showNav = () => {
      if (!hidden) return;
      hidden = false;
      stopForming();
      nav.classList.remove("gone");
      if (reduce) return;
      const f = scheduler();
      forming = f;
      pill(0);
      drop(0);
      nav.classList.add("forming");
      let left = 2;
      const finish = () => --left === 0 && stopForming();
      f.spring(0, 1, pill, { k: 260, c: 26, done: finish });
      f.after(120, () => f.spring(0, 1, drop, { k: 300, c: 26, done: finish }));
    };
    addEventListener("nav:hide", hideNav);
    addEventListener("nav:show", showNav);

    const named = [...document.querySelectorAll<HTMLElement>("main [data-name]")];
    let wasReady = false;
    const unsub = onFrame(({ H, y, moved }) => {
      if (!ready) return;
      if (!moved && wasReady) return;
      wasReady = true;
      let nm: string = FIRST;
      for (const sec of named) if (box(sec).top - y < H * 0.4) nm = sec.dataset.name!;
      setCrumb(nm);
    });

    return () => {
      removeEventListener("nav:hide", hideNav);
      removeEventListener("nav:show", showNav);
      stopForming();
      nav.classList.remove("gone");
      offHero();
      unsub();
      s.dispose();
    };
  }, []);

  // dropdown: springs open from the crumb
  useLayoutEffect(() => {
    const menu = menuRef.current!;
    if (!open || prefersReducedMotion()) {
      menu.style.removeProperty("transform");
      menu.style.removeProperty("opacity");
      return;
    }
    const draw = (p: number) => {
      menu.style.opacity = String(cl(p * 1.4));
      menu.style.transform = `translateX(-50%) translateY(${(p - 1) * 10}px) scale(${0.94 + 0.06 * p})`;
    };
    draw(0);
    return spring(0, 1, draw, NAVIGATION_SPRING);
  }, [open]);

  // close on Escape or a press outside
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        crumbRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <nav className="top pre" id="nav" aria-label="Main" ref={navRef}>
      <a className="brand" href="#top" aria-label="UX Hub, back to top">
        <NavLogo />
      </a>
      <svg className="sep" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <button
        className="crumb"
        id="crumb"
        ref={crumbRef}
        aria-expanded={open}
        aria-controls="menu"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sr">Current section: </span>
        <CrumbLabel ref={labelRef} />
        <svg viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="menu" id="menu" ref={menuRef} hidden={!open}>
        {SECTIONS.map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            aria-current={sec.name === current ? "true" : undefined}
            onClick={() => setOpen(false)}
          >
            {sec.name}
            <small>{sec.alt}</small>
          </a>
        ))}
      </div>
    </nav>
  );
}
