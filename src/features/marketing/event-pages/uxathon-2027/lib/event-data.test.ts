import { describe, expect, it } from "vitest";

import { datetimeLocalToTimestamptz } from "@/lib/date";
import { countdown } from "@/features/marketing/event-pages/uxathon-2027/hooks/useClimbReadouts";
import { metadata } from "@/features/marketing/event-pages/uxathon-2027/metadata";
import type { EventRow } from "@/lib/supabase/models";

import { deadlineFor, deadlineSentence, formatDeadline, loaderDates, startDay } from "./event-data";

/** 11:59 PM Pacific on Dec 26, 2026: 06:59 UTC the next day (BC stays on UTC-7 from 2026). */
const CLOSES = datetimeLocalToTimestamptz("2026-12-26T23:59")!;
const EVENT = {
  registration_closes_at: CLOSES,
  starts_at: datetimeLocalToTimestamptz("2027-01-09T09:00")!,
  ends_at: datetimeLocalToTimestamptz("2027-01-10T17:00")!,
  requires_application: true,
};

describe("deadlineFor", () => {
  it("formats an open application window's close in Pacific time", () => {
    const deadline = deadlineFor(EVENT, { kind: "app-open", closesAt: CLOSES });
    expect(CLOSES).toBe("2026-12-27T06:59:00.000Z");
    expect(deadline).toEqual({
      at: Date.parse(CLOSES),
      lead: "Applications close",
      short: "Dec 26, 2026",
      long: "December 26, 2026",
      time: "11:59 PM",
    });
    expect(deadlineSentence(deadline!)).toBe("Applications close Dec 26, 2026 at 11:59 PM PT.");
  });

  it("reads the event's close before applications open", () => {
    expect(deadlineFor(EVENT, { kind: "app-upcoming", opensAt: "2026-12-01T08:00:00Z" })?.short).toBe("Dec 26, 2026");
  });

  it("falls back to the start for registration, as the state does", () => {
    const event = { ...EVENT, registration_closes_at: null, requires_application: false };
    const deadline = deadlineFor(event, { kind: "reg-upcoming", opensAt: "2026-12-01T08:00:00Z" });
    expect(deadline?.lead).toBe("Registration closes");
    expect(deadline?.long).toBe("January 9, 2027");
    expect(deadline?.time).toBe("9:00 AM");
  });

  it("has none once the window has no close, or is closed, full, past or canceled", () => {
    expect(deadlineFor(EVENT, { kind: "app-open", closesAt: null })).toBeNull();
    expect(deadlineFor(EVENT, { kind: "app-missed", closedAt: CLOSES })).toBeNull();
    expect(deadlineFor(EVENT, { kind: "reg-full" })).toBeNull();
    expect(deadlineFor(EVENT, { kind: "reg-past" })).toBeNull();
    expect(deadlineFor(EVENT, { kind: "canceled", note: null, ticketId: null })).toBeNull();
  });

  it("ignores a value that isn't a time", () => {
    expect(formatDeadline("not a date", true)).toBeNull();
    expect(formatDeadline(null, true)).toBeNull();
  });
});

describe("the event's dates", () => {
  it("prints the loader's dates with the year", () => {
    expect(loaderDates(EVENT)).toBe("Jan 9–10, 2027");
    expect(loaderDates({ starts_at: EVENT.starts_at, ends_at: null })).toBe("Jan 9, 2027");
  });

  it("names both years across New Year", () => {
    expect(
      loaderDates({
        starts_at: datetimeLocalToTimestamptz("2026-12-30T09:00")!,
        ends_at: datetimeLocalToTimestamptz("2027-01-02T17:00")!,
      }),
    ).toBe("Dec 30, 2026–Jan 2, 2027");
  });

  it("prints the Apply card's start day", () => {
    expect(startDay(EVENT)).toBe("January 9");
  });

  it("has nothing without a start", () => {
    expect(loaderDates({ starts_at: null, ends_at: null })).toBeNull();
    expect(startDay({ starts_at: null })).toBeNull();
  });
});

describe("countdown", () => {
  const at = Date.parse(CLOSES);
  it("counts down to the event's close, then says it's closed", () => {
    expect(countdown(at - (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, at)).toBe("2d 03:04:05 left");
    expect(countdown(at, at)).toBe("Closed");
  });
});

describe("metadata", () => {
  it("uses the original site's copy with the event's deadline and the summit image", () => {
    const meta = metadata(EVENT as EventRow);
    expect(meta.title).toBe("UXathon 2027");
    expect(meta.description).toBe(
      "UXathon 2027 is UBC UX Hub's 24-hour design competition: solve a real design brief and pitch it to industry judges. Applications close Dec 26, 2026 at 11:59 PM PT.",
    );
    expect(meta.openGraph?.images).toEqual([expect.objectContaining({ url: "/events/uxathon-2027/og.jpg" })]);
  });

  it("drops the deadline sentence without a close", () => {
    expect(metadata({ ...EVENT, registration_closes_at: null } as EventRow).description).toBe(
      "UXathon 2027 is UBC UX Hub's 24-hour design competition: solve a real design brief and pitch it to industry judges.",
    );
  });
});
