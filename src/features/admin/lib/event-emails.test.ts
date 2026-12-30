import { describe, expect, it } from "vitest";

import { plainDescription } from "@/lib/event-description";
import { EVENT_EMAILS, type EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { EventReminderKind } from "@/lib/supabase-helpers/event-reminders";
import type { SaveAdminEventInput } from "../event-builder-actions";
import {
  describeBulkUsage,
  eventEmailRows,
  eventEmailSettings,
  eventEmailsLocked,
  eventEmailsNotice,
  reminderCapWarning,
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
  regular_price: 15,
  member_price: 0,
  configured_price: null,
};
const none = Object.fromEntries(EVENT_EMAILS.map((email) => [email, { sent: 0, waiting: 0, failed: 0 }])) as EventEmailStatus;

function rows(changes: Partial<typeof event> = {}, options: { release?: string | null; status?: EventEmailStatus; studentEvents?: boolean; off?: string[]; times?: EventReminderKind[] } = {}) {
  const list = eventEmailRows({
    event: { ...event, ...changes },
    decisionsReleaseAt: options.release ?? null,
    settings: eventEmailSettings({}, { messages: {}, switched_off: options.off ?? [] }, {
      enabled: !options.off?.includes("event_reminder"),
      times: options.times ?? ["1d"],
      since: {},
    }),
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

  it("says an email is off, without hiding what went out", () => {
    expect(rows().received).toMatchObject({ off: false, idle: "None yet" });
    const sent = { ...none, received: { sent: 107, waiting: 0, failed: 0 } };
    expect(rows({}, { off: ["received", "rejected"], status: sent })).toMatchObject({
      received: { off: true, counts: { sent: 107 } }, rejected: { off: true }, waitlisted: { off: false },
    });
  });

  it("says when a known send time is, in Vancouver", () => {
    expect(rows().event_reminder).toMatchObject({ off: false, when: "1 day before the event", idle: "Scheduled for Jan 14" });
    expect(rows({}, { times: ["2h"] }).event_reminder.idle).toBe("Scheduled for Jan 15");
    expect(rows({}, { times: ["1w", "1d"] }).event_reminder).toMatchObject({ when: "1 week, 1 day before the event", idle: "Scheduled for Jan 8" });
    // The day-before time has passed; the 2-hour one hasn't.
    expect(rows({ starts_at: "2026-12-29T10:00:00Z", ends_at: "2026-12-29T12:00:00Z" }, { times: ["1d", "2h"] }).event_reminder.idle).toBe("Scheduled for Dec 29");
    expect(rows({}, { release: "2027-01-02T06:00:00Z" }).accepted).toMatchObject({ when: "When decisions are released", idle: "Scheduled for Jan 1" });
    expect(rows({}, { release: "2026-12-01T00:00:00Z" }).accepted.idle).toBe("None yet");
    expect(rows().accepted).toMatchObject({ when: "When a decision is made", idle: "None yet" });
  });

  it("schedules nothing that won't send", () => {
    expect(rows({}, { off: ["event_reminder"] }).event_reminder).toMatchObject({ off: true, when: "Before the event" });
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

describe("eventEmailSettings", () => {
  it("reads each email's switch and message with the version a save compares", () => {
    const accepted = plainDescription("Bring a laptop");
    const settings = eventEmailSettings(
      { accepted, rejected: "malformed", received: accepted },
      { messages: { event_reminder: accepted, waitlisted: accepted } as never, switched_off: ["received"] },
      { enabled: false, times: ["1w", "2h"], since: { "1w": "2026-12-01T00:00:00Z" } }
    );
    const standard = { enabled: true, message: null, reminder: null, version: '{"enabled":true,"message":null}' };
    expect(settings).toEqual({
      accepted: { ...standard, message: accepted, version: JSON.stringify({ enabled: true, message: accepted }) },
      // Each message only from its own settings.
      waitlisted: standard,
      rejected: { ...standard, version: '{"enabled":true,"message":"malformed"}' },
      received: { ...standard, enabled: false, version: '{"enabled":false,"message":null}' },
      offer_reminder: standard,
      registration_confirmed: standard,
      refund_issued: standard,
      event_reminder: {
        enabled: false,
        message: accepted,
        reminder: { times: ["1w", "2h"], since: { "1w": "2026-12-01T00:00:00Z" } },
        version: JSON.stringify({ enabled: false, message: accepted, times: ["1w", "2h"] }),
      },
    });
    expect(eventEmailSettings(undefined, null, { enabled: true, times: ["1d"], since: {} }).received).toEqual(standard);
  });
});

describe("reminderCapWarning", () => {
  it("warns only when more people hold tickets than can be emailed in a day", () => {
    expect(reminderCapWarning(70, 70)).toBeNull();
    expect(reminderCapWarning(5000, null)).toBeNull();
    expect(reminderCapWarning(71, 70)).toMatch(/71 attendees, but only 70 application and reminder emails/);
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
