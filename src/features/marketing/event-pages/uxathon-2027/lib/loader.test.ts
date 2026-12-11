// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOADER_HTML } from "./loader-markup";
import { playLoader } from "./loader";

const html = document.documentElement;
let reduce = false;
const events: string[] = [];
const record = (e: Event) => events.push(e.type);

beforeEach(() => {
  reduce = false;
  events.length = 0;
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduce"), media: query }));
  // jsdom has no Web Animations; the loader only starts them and, once, waits on onfinish.
  Element.prototype.animate = vi.fn(() => ({ onfinish: null, cancel() {} }) as unknown as Animation);
  document.body.innerHTML = LOADER_HTML;
  document.addEventListener("loader:reveal", record);
  document.addEventListener("loader:done", record);
});

afterEach(() => {
  document.removeEventListener("loader:reveal", record);
  document.removeEventListener("loader:done", record);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const untouched = () => {
  expect(html.style.overflow).toBe("");
  expect(html.style.getPropertyValue("--xmask")).toBe("");
  expect(html.style.getPropertyValue("--grain")).toBe("");
  expect(html.dataset.loader).toBeUndefined();
};

describe("playLoader", () => {
  it("locks scrolling, reveals the page, then removes itself", () => {
    const stop = playLoader("Jan 9–10, 2027");
    expect(html.style.overflow).toBe("hidden");

    vi.advanceTimersByTime(3100);
    expect(events).toEqual(["loader:reveal"]);
    expect(html.dataset.loader).toBe("revealed");

    vi.advanceTimersByTime(1000);
    expect(events).toEqual(["loader:reveal", "loader:done"]);
    expect(document.getElementById("loader")).toBeNull();
    expect(html.style.overflow).toBe("");

    stop();
    untouched();
  });

  it.each([
    ["among the photos", 1500],
    ["during the exit, while the blur clears frame by frame", 3060],
  ])("undoes everything when the page goes %s", (_, ms) => {
    const stop = playLoader("Jan 9–10, 2027");
    vi.advanceTimersByTime(ms);
    stop();

    untouched();
    expect(vi.getTimerCount()).toBe(0);
    const before = [...events];
    vi.advanceTimersByTime(5000);
    expect(events).toEqual(before);
    untouched();
  });

  it("shows the last frame and fades out with reduced motion", () => {
    reduce = true;
    const stop = playLoader("Jan 9–10, 2027");
    expect(document.getElementById("lTL")?.lastElementChild?.textContent).toBe("UXathon 2027");

    vi.advanceTimersByTime(1200);
    expect(events).toEqual(["loader:reveal"]);
    vi.advanceTimersByTime(800);
    expect(events).toEqual(["loader:reveal", "loader:done"]);

    stop();
    untouched();
  });
});
