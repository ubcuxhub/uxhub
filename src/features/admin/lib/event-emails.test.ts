import { describe, expect, it } from "vitest";

import { plainDescription } from "@/lib/event-description";
import { EVENT_EMAILS, type EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { SaveAdminEventInput } from "../event-builder-actions";
import {
  describeBulkUsage,
  eventEmailRows,
  eventEmailMessages,
  eventEmailsLocked,
  eventEmailsNotice,
  usageResetTime,
  withoutEmailSettings,
} from "./event-emails";

const now = new Date("2026-12-28T20:00:00Z");
const event = {
  status: "active" as "draft" | "active",
  canceled_at: null as string | null,
  starts_at: "2027-01-15T17:00:00Z",
  ends_at: "2027-01-15T20:00:00Z",
  requires_application: true,
  reminder_schedule: "1d",
  regular_price: 15,
  member_price: 0,
  configured_price: null,
};
const none = Object.fromEntries(EVENT_EMAILS.map((email) => [email, { sent: 0, waiting: 0, failed: 0 }])) as EventEmailStatus;

function rows(changes: Partial<typeof event> = {}, options: { release?: string | null; status?: EventEmailStatus; studentEvents?: boolean; received?: boolean } = {}) {
  const list = eventEmailRows({
    event: { ...event, ...changes },
    decisionsReleaseAt: options.release ?? null,
    applicationReceived: options.received ?? true,
    status: options.status ?? none,
    studentEvents: options.studentEvents ?? true,
    now,
  });
  return Object.fromEntries(list.map((row) => [row.email, row]));
}

describe("eventEmailRows", () => {
  it("lists only the emails the event can send", () => {
    expect(Object.keys(rows())).toEqual([...EVENT_EMAILS]);
    expect(Object.keys(rows({ requires_application: false, regular_price: 0 }))).toEqual(["registration_confirmed", "event_reminder"]);
    // A refund that happened still shows after the event becomes free.
    const refunded = { ...none, refund_issued: { sent: 1, waiting: 0, failed: 0 } };
    expect(Object.keys(rows({ requires_application: false, regular_price: 0 }, { status: refunded }))).toContain("refund_issued");
  });

  it("says Application received is off, without hiding what went out", () => {
    expect(rows().received).toMatchObject({ off: false, idle: "None yet" });
    const sent = { ...none, received: { sent: 107, waiting: 0, failed: 0 } };
    expect(rows({}, { received: false, status: sent }).received).toMatchObject({ off: true, counts: { sent: 107 } });
  });

  it("says when a known send time is, in Vancouver", () => {
    expect(rows().event_reminder).toMatchObject({ off: false, when: "1 day before the event", idle: "Scheduled for Jan 14" });
    expect(rows({ reminder_schedule: "2h" }).event_reminder.idle).toBe("Scheduled for Jan 15");
    expect(rows({ reminder_schedule: "both" }).event_reminder.idle).toBe("Scheduled for Jan 14");
    // The day-before time has passed; the 2-hour one hasn't.
    expect(rows({ reminder_schedule: "both", starts_at: "2026-12-29T10:00:00Z", ends_at: "2026-12-29T12:00:00Z" }).event_reminder.idle).toBe("Scheduled for Dec 29");
    expect(rows({}, { release: "2027-01-02T06:00:00Z" }).accepted).toMatchObject({ when: "When decisions are released", idle: "Scheduled for Jan 1" });
    expect(rows({}, { release: "2026-12-01T00:00:00Z" }).accepted.idle).toBe("None yet");
    expect(rows().accepted).toMatchObject({ when: "When a decision is made", idle: "None yet" });
  });

  it("schedules nothing that won't send", () => {
    expect(rows({ reminder_schedule: "off" }).event_reminder).toMatchObject({ off: true, when: "Before the event starts", idle: "None yet" });
    expect(rows({ status: "draft" }).event_reminder.idle).toBe("None yet");
    expect(rows({}, { studentEvents: false }).event_reminder.idle).toBe("None yet");
    expect(rows({ canceled_at: "2026-12-20T00:00:00Z" }).event_reminder.idle).toBe("None sent");
  });
});

describe("eventEmailsNotice", () => {
  const notice = (changes: Partial<typeof event> = {}, studentEvents = true) => eventEmailsNotice({ ...event, ...changes }, studentEvents, now);
  const ended = { starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-02T00:00:00Z" };

  it("says why emails aren't sending, most final reason first", () => {
    expect(notice()).toBeNull();
    expect(notice({ status: "draft" })).toMatch(/draft.*only UX Hub execs/);
    expect(notice({ status: "draft", requires_application: false })).toMatch(/start once it’s published/);
    expect(notice({ status: "draft" }, false)).toMatch(/Student events are off/);
    expect(notice(ended, false)).toMatch(/has ended/);
    expect(notice({ ...ended, canceled_at: "2026-11-30T00:00:00Z" })).toMatch(/canceled/);
  });

  it("locks editing once the event is over", () => {
    expect(eventEmailsLocked(event, now)).toBe(false);
    expect(eventEmailsLocked({ ...event, ...ended }, now)).toBe(true);
    expect(eventEmailsLocked({ ...event, canceled_at: "2026-12-20T00:00:00Z" }, now)).toBe(true);
  });
});

describe("describeBulkUsage", () => {
  it("resets at midnight UTC, on Vancouver's clock", () => {
    expect(usageResetTime(now)).toBe("5:00 PM");
    // Before BC stopped changing its clocks.
    expect(usageResetTime(new Date("2026-01-10T20:00:00Z"))).toBe("4:00 PM");
    // The last day of a month and year.
    expect(usageResetTime(new Date("2026-12-31T23:59:59Z"))).toBe("5:00 PM");
  });

  it("covers under the cap, at it, no cap and a cap of none", () => {
    expect(describeBulkUsage(12, 70, now)).toBe("12 of 70 application and reminder emails sent today, across all events. The count resets at 5:00 PM.");
    expect(describeBulkUsage(70, 70, now)).toBe("70 of 70 application and reminder emails sent today, across all events. The rest go out after 5:00 PM.");
    expect(describeBulkUsage(90, null, now)).toBe("90 application and reminder emails sent today, across all events.");
    expect(describeBulkUsage(0, 0, now)).toBe("Application and reminder emails are paused for all events.");
  });
});

describe("eventEmailMessages", () => {
  it("reads each message with the version a save compares", () => {
    const accepted = plainDescription("Bring a laptop");
    expect(eventEmailMessages({ accepted, rejected: "malformed", received: accepted }, { event_reminder: accepted, waitlisted: accepted })).toEqual({
      accepted: { message: accepted, version: JSON.stringify(accepted) },
      waitlisted: { message: null, version: "null" },
      rejected: { message: null, version: '"malformed"' },
      // Each only from its own settings.
      received: { message: null, version: "null" },
      offer_reminder: { message: null, version: "null" },
      registration_confirmed: { message: null, version: "null" },
      event_reminder: { message: accepted, version: JSON.stringify(accepted) },
    });
    expect(eventEmailMessages(undefined, undefined).accepted).toEqual({ message: null, version: "null" });
  });
});

describe("withoutEmailSettings", () => {
  it("drops both settings an older builder still sends, and nothing else", () => {
    const stale = {
      expectedImageUrl: null,
      event: { name: "Event", reminder_schedule: "off" },
      applicationTiming: { decisions_release_at: null, confirmation_deadline: "2027-01-08T00:00:00Z", decision_messages: { accepted: null } },
      checkInSessions: [], mentorIds: [], sponsorIds: [], applicationQuestions: [],
    } as SaveAdminEventInput;
    expect(withoutEmailSettings(stale)).toEqual({
      ...stale,
      event: { name: "Event" },
      applicationTiming: { decisions_release_at: null, confirmation_deadline: "2027-01-08T00:00:00Z" },
    });
    expect(withoutEmailSettings({ ...stale, applicationTiming: undefined })).not.toHaveProperty("applicationTiming.decisions_release_at");
  });
});
