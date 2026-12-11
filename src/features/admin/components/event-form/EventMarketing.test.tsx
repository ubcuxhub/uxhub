// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EventMarketing } from "./EventMarketing";
import { defaultFormState, type EventFormState } from "./event-form-schema";

vi.mock("@/features/marketing/event-pages/slugs", () => ({ hasCustomEventPage: (slug: string) => slug === "uxathon-2027" }));

beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(cleanup);

const NOTE = /custom page built in code/;

function Form({ initial }: { initial: Partial<EventFormState> }) {
  const [state, setState] = useState<EventFormState>({ ...defaultFormState, marketing_mode: "hosted", ...initial });
  const change = <K extends keyof EventFormState>(field: K, value: EventFormState[K]) => setState(current => ({ ...current, [field]: value }));
  return <EventMarketing state={state} urlLocked={false} onChange={change} />;
}

describe("custom event page note", () => {
  it("tells execs a hosted event with a hand-built page that renaming the slug drops it", () => {
    render(<Form initial={{ page_slug: "uxathon-2027", slug_edited: true }} />);
    expect(screen.getByRole("note").textContent).toMatch(NOTE);
    fireEvent.change(screen.getByLabelText("Page URL"), { target: { value: "uxathon-2027-v2" } });
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("follows the slug suggested from the name", () => {
    render(<Form initial={{ name: "UXathon 2027", page_slug: "", slug_edited: false }} />);
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it.each(["external", "disabled"] as const)("stays hidden when the marketing page is %s", (mode) => {
    render(<Form initial={{ page_slug: "uxathon-2027", slug_edited: true, marketing_mode: mode }} />);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("stays hidden for an event without one", () => {
    render(<Form initial={{ page_slug: "design-sprint", slug_edited: true }} />);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
