// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PRE_PAINT_SCRIPT } from "@/features/marketing/event-pages/uxathon-2027/lib/loader-markup";

const { playLoader, stopLoader } = vi.hoisted(() => {
  const stopLoader = vi.fn();
  return { stopLoader, playLoader: vi.fn(() => stopLoader) };
});
vi.mock("@/features/marketing/event-pages/uxathon-2027/lib/loader", () => ({ playLoader }));

import { Loader } from "./Loader";

let reduce = false;
beforeEach(() => {
  reduce = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce"), media: query }));
  playLoader.mockClear();
  stopLoader.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The page's root, as `UxathonPage` renders it around the loader. */
const renderInRoot = () => {
  const root = document.createElement("div");
  root.className = "uxathon-2027";
  document.body.appendChild(root);
  return { root, ...render(<Loader finalDate="Jan 9–10, 2027" />, { container: root }) };
};

describe("Loader on a client navigation", () => {
  it("renders the loader and plays it with the event's dates", () => {
    const { root } = renderInRoot();
    expect(root.querySelector("#loader")).not.toBeNull();
    expect(playLoader).toHaveBeenCalledWith("Jan 9–10, 2027");
  });

  it("holds the hero in its start state, since the inline script never runs", () => {
    const { root } = renderInRoot();
    expect(root.classList.contains("entering")).toBe(true);
  });

  it("leaves the hero alone with reduced motion", () => {
    reduce = true;
    const { root } = renderInRoot();
    expect(root.classList.contains("entering")).toBe(false);
    expect(playLoader).toHaveBeenCalled();
  });

  it("renders its script inert on the client", () => {
    const { root } = renderInRoot();
    const script = root.querySelector("script");
    expect(script?.getAttribute("type")).toBe("text/plain");
    expect(script?.innerHTML).toBe(PRE_PAINT_SCRIPT);
  });

  it("stops the animation and drops the start state when the page goes mid-intro", () => {
    const { root, unmount } = renderInRoot();
    unmount();
    expect(stopLoader).toHaveBeenCalledOnce();
    expect(root.classList.contains("entering")).toBe(false);
  });
});

describe("PRE_PAINT_SCRIPT", () => {
  const runIn = (root: HTMLElement) => {
    const script = document.createElement("script");
    root.appendChild(script);
    vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
    new Function(PRE_PAINT_SCRIPT)();
    vi.restoreAllMocks();
  };

  it("paints the hero's start state on the page's root and keeps the loader, on every load", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div><div id="loader"></div></div>';
    document.body.appendChild(root);
    runIn(root);
    runIn(root); // a reload: nothing remembers the last visit
    expect(root.classList.contains("entering")).toBe(true);
    expect(root.querySelector("#loader")).not.toBeNull();
    root.remove();
  });

  it("paints nothing with reduced motion", () => {
    reduce = true;
    const root = document.createElement("div");
    document.body.appendChild(root);
    runIn(root);
    expect(root.classList.contains("entering")).toBe(false);
    root.remove();
  });
});
