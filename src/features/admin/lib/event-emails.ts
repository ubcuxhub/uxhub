import type { SaveAdminEventInput } from "../event-builder-actions";
import { formatEventDate, formatEventTime } from "@/lib/date";
import { isDecisionKind, parseEmailMessage } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { EventEmailSettingsRow, EventRow } from "@/lib/supabase/models";
import { EVENT_EMAILS, type EventEmail, type EventEmailCounts, type EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { EVENT_REMINDER_KINDS, REMINDER_LEAD_HOURS, type EventReminderChoice, type EventReminderKind } from "@/lib/supabase-helpers/event-reminders";

import { eventHasEnded } from "./event-facts";

/** The event manager's Emails tab (docs/event-emails.md): what it lists and says. */

/** One email's switch, message and, for the reminder, times. */
export interface EventEmailSetting {
  enabled: boolean;
  message: EventDescription | null;
  /** The event reminder's times, whether or not it is on. */
  reminder: Pick<EventReminderChoice, "times" | "since"> | null;
  /** What a save compares with what is stored by then. */
  version: string;
}

export type EventEmailSettings = Record<EventEmail, EventEmailSetting>;

/** The stored value in the form `save_event_email` compares. */
export function eventEmailVersion(enabled: boolean, message: unknown, times?: EventReminderKind[]): string {
  return JSON.stringify({ enabled, message: message ?? null, ...(times ? { times } : {}) });
}

/**
 * Each email's stored settings: decision messages from the application
 * settings, the rest from the email settings. A malformed message reads as
 * blank, which is how the senders treat it.
 */
export function eventEmailSettings(
  decisionMessages: unknown,
  settings: Pick<EventEmailSettingsRow, "messages" | "switched_off"> | null,
  reminder: EventReminderChoice
): EventEmailSettings {
  return Object.fromEntries(
    EVENT_EMAILS.map((email) => {
      const messages = isDecisionKind(email) ? decisionMessages : settings?.messages;
      const message = (messages as Record<string, unknown> | null | undefined)?.[email] ?? null;
      const isReminder = email === "event_reminder";
      const enabled = isReminder ? reminder.enabled : !settings?.switched_off.includes(email);
      return [
        email,
        {
          enabled,
          message: parseEmailMessage(message) ?? null,
          reminder: isReminder ? { times: reminder.times, since: reminder.since } : null,
          version: eventEmailVersion(enabled, message, isReminder ? reminder.times : undefined),
        },
      ];
    })
  ) as EventEmailSettings;
}

export const REMINDER_LABELS: Record<EventReminderKind, string> = {
  "1w": "1 week",
  "3d": "3 days",
  "1d": "1 day",
  "2h": "2 hours",
};

const HOUR = 60 * 60 * 1000;

/** When a reminder is due, or null while the event has no start time. */
export function reminderSendTime(startsAt: string | null, kind: EventReminderKind): number | null {
  const start = startsAt ? Date.parse(startsAt) : NaN;
  return Number.isNaN(start) ? null : start - REMINDER_LEAD_HOURS[kind] * HOUR;
}

/** Said in the reminder's panel when not everyone can get one the same day, or null. */
export function reminderCapWarning(attendees: number, cap: number | null): string | null {
  if (cap === null || attendees <= cap) return null;
  return `This event has ${attendees.toLocaleString("en-CA")} attendees, but only ${cap.toLocaleString("en-CA")} application and reminder emails can go out a day. Some reminders will be late or won’t go out.`;
}

export interface EventEmailRow {
  email: EventEmail;
  name: string;
  /** What sends it. */
  when: string;
  /** Switched off, whatever was sent before. */
  off: boolean;
  counts: EventEmailCounts;
  /** Said when every count is zero and it isn't off. */
  idle: string;
}

type EmailEvent = Pick<
  EventRow,
  | "status"
  | "canceled_at"
  | "starts_at"
  | "ends_at"
  | "requires_application"
  | "regular_price"
  | "member_price"
  | "configured_price"
>;

/** Whether the event is over, so its emails can't be edited any more. */
export function eventEmailsLocked(event: Pick<EmailEvent, "status" | "canceled_at" | "starts_at" | "ends_at">, now: Date) {
  return event.canceled_at !== null || eventHasEnded(event, now);
}

/** The emails this event can send, in the order people get them. */
export function eventEmailRows({
  event,
  decisionsReleaseAt,
  settings,
  status,
  studentEvents,
  now,
}: {
  event: EmailEvent;
  decisionsReleaseAt: string | null;
  settings: EventEmailSettings;
  status: EventEmailStatus;
  studentEvents: boolean;
  now: Date;
}): EventEmailRow[] {
  const over = eventEmailsLocked(event, now);
  const sends = event.status === "active" && !over && studentEvents;
  const nothing = over ? "None sent" : "None yet";
  const scheduled = (at: number | null) =>
    sends && at !== null && at > now.getTime()
      ? `Scheduled for ${formatEventDate(new Date(at).toISOString(), { month: "short", year: undefined })}`
      : nothing;
  const row = (email: EventEmail, name: string, when: string, idle = nothing): EventEmailRow => ({
    email,
    name,
    when,
    off: !settings[email].enabled,
    counts: status[email],
    idle,
  });

  const release = decisionsReleaseAt ? Date.parse(decisionsReleaseAt) : null;
  const decided = release === null ? "When a decision is made" : "When decisions are released";
  const paid = [event.regular_price, event.member_price, event.configured_price].some((price) => Number(price) > 0);
  const refunds = Object.values(status.refund_issued).some((count) => count > 0);

  const { enabled: reminding, reminder } = settings.event_reminder;
  const times = reminder?.times ?? [];
  const nextReminder = EVENT_REMINDER_KINDS.filter((kind) => times.includes(kind))
    .map((kind) => reminderSendTime(event.starts_at, kind))
    .find((time) => time !== null && time > now.getTime());

  return [
    ...(event.requires_application
      ? [
          row("received", "Application received", "When someone applies"),
          row("accepted", "Accepted", decided, scheduled(release)),
          row("waitlisted", "Waitlisted", decided, scheduled(release)),
          row("rejected", "Not accepted", decided, scheduled(release)),
          row("offer_reminder", "Confirm your spot", "24 hours before the offer expires"),
        ]
      : []),
    row("registration_confirmed", "Registration confirmed", "When someone registers"),
    row(
      "event_reminder",
      "Event reminder",
      reminding ? `${times.map((kind) => REMINDER_LABELS[kind]).join(", ")} before the event` : "Before the event",
      scheduled(nextReminder ?? null)
    ),
    ...(paid || refunds ? [row("refund_issued", "Refund issued", "When a refund goes through")] : []),
  ];
}

/** Why some or all of the event's emails aren't sending, or null. */
export function eventEmailsNotice(event: EmailEvent, studentEvents: boolean, now: Date): string | null {
  const bulk = event.requires_application ? "Application and reminder emails" : "Reminder emails";
  if (event.canceled_at !== null) return `This event is canceled. ${bulk} have stopped. Refund emails still go out.`;
  if (eventHasEnded(event, now)) return `This event has ended. ${bulk} have stopped.`;
  if (!studentEvents) return `Student events are off, so ${bulk.toLowerCase()} aren’t going out.`;
  if (event.status !== "active") {
    return event.requires_application
      ? "This event is a draft. Until it’s published, only UX Hub execs who apply get its application emails."
      : "This event is a draft. Its emails start once it’s published.";
  }
  return null;
}

/** When the daily count starts again: the next midnight UTC, as "4:00 PM" Pacific. */
export function usageResetTime(now: Date): string {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return formatEventTime(new Date(midnight).toISOString())!;
}

/** Today's bulk email use in a line. `cap` null is no limit; 0 holds everything. */
export function describeBulkUsage(used: number, cap: number | null, now: Date): string {
  const emails = "application and reminder emails";
  if (cap === null) return `${used} ${emails} sent today, across all events.`;
  if (cap === 0) return `Application and reminder emails are paused for all events.`;
  const reset = usageResetTime(now);
  return `${used} of ${cap} ${emails} sent today, across all events. ${
    used >= cap ? `The rest go out after ${reset}.` : `The count resets at ${reset}.`
  }`;
}

/**
 * A builder save without the two settings that belong to the Emails tab. The
 * builder stopped sending them, but a page left open from before would still
 * overwrite what the tab saved.
 */
export function withoutEmailSettings(input: SaveAdminEventInput): SaveAdminEventInput {
  const event = { ...input.event };
  delete event.reminder_schedule;
  const timing = input.applicationTiming;
  return {
    ...input,
    event,
    ...(timing && {
      applicationTiming: {
        decisions_release_at: timing.decisions_release_at,
        confirmation_deadline: timing.confirmation_deadline,
      },
    }),
  };
}
