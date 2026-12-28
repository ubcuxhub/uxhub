import type { SaveAdminEventInput } from "../event-builder-actions";
import { formatEventDate, formatEventTime } from "@/lib/date";
import { isDecisionKind, MESSAGE_EMAILS, parseEmailMessage, type MessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { EventRow } from "@/lib/supabase/models";
import type { EventEmail, EventEmailCounts, EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";

import { eventHasEnded } from "./event-facts";

/** The event manager's Emails tab (docs/event-emails.md): what it lists and says. */

/** A message as the tab loaded it. `version` is what a save compares. */
export interface EventEmailMessage {
  message: EventDescription | null;
  version: string;
}

export type EventEmailMessages = Record<MessageEmail, EventEmailMessage>;

/**
 * Each email's stored message: decisions from the application settings, the
 * rest from the email settings. A malformed message reads as blank, which is
 * how the senders treat it.
 */
export function eventEmailMessages(decisionMessages: unknown, messages: unknown): EventEmailMessages {
  return Object.fromEntries(
    MESSAGE_EMAILS.map((email) => {
      const stored = isDecisionKind(email) ? decisionMessages : messages;
      const value = (stored as Record<string, unknown> | null | undefined)?.[email] ?? null;
      return [email, { message: parseEmailMessage(value) ?? null, version: JSON.stringify(value) }];
    })
  ) as EventEmailMessages;
}

export const REMINDER_LABELS: Record<ReminderSchedule, string> = {
  off: "Off",
  "1d": "1 day before",
  "2h": "2 hours before",
  both: "1 day and 2 hours before",
};

export interface EventEmailRow {
  email: EventEmail;
  name: string;
  /** What sends it. */
  when: string;
  counts: EventEmailCounts;
  /** Said when every count is zero; null says nothing. */
  idle: string | null;
}

export interface EventEmailGroup {
  title: string;
  rows: EventEmailRow[];
}

type EmailEvent = Pick<
  EventRow,
  | "status"
  | "canceled_at"
  | "starts_at"
  | "ends_at"
  | "requires_application"
  | "reminder_schedule"
  | "regular_price"
  | "member_price"
  | "configured_price"
>;

const HOUR = 60 * 60 * 1000;

/** The event's next reminder, or null when none is still to come. */
function nextReminderAt(event: EmailEvent, now: number): number | null {
  const start = event.starts_at ? Date.parse(event.starts_at) : NaN;
  if (Number.isNaN(start)) return null;
  const schedule = event.reminder_schedule;
  const times = [
    ...(schedule === "1d" || schedule === "both" ? [start - 24 * HOUR] : []),
    ...(schedule === "2h" || schedule === "both" ? [start - 2 * HOUR] : []),
  ];
  return times.find((time) => time > now) ?? null;
}

/** Whether the event is over, so its emails can't be edited any more. */
export function eventEmailsLocked(event: Pick<EmailEvent, "status" | "canceled_at" | "starts_at" | "ends_at">, now: Date) {
  return event.canceled_at !== null || eventHasEnded(event, now);
}

/** The emails this event can send, in the order people get them. */
export function eventEmailGroups({
  event,
  decisionsReleaseAt,
  applicationReceived,
  status,
  studentEvents,
  now,
}: {
  event: EmailEvent;
  decisionsReleaseAt: string | null;
  /** Whether "Application received" goes out. */
  applicationReceived: boolean;
  status: EventEmailStatus;
  studentEvents: boolean;
  now: Date;
}): EventEmailGroup[] {
  const over = eventEmailsLocked(event, now);
  const sends = event.status === "active" && !over && studentEvents;
  const nothing = over ? "None sent" : "None yet";
  const scheduled = (at: number | null) =>
    sends && at !== null && at > now.getTime()
      ? `Scheduled for ${formatEventDate(new Date(at).toISOString(), { month: "short", year: undefined })}`
      : nothing;
  const row = (email: EventEmail, name: string, when: string, idle: string | null = nothing): EventEmailRow => ({
    email,
    name,
    when,
    counts: status[email],
    idle,
  });

  const release = decisionsReleaseAt ? Date.parse(decisionsReleaseAt) : null;
  const decided = release === null ? "When a decision is made" : "When decisions are released";
  const paid = [event.regular_price, event.member_price, event.configured_price].some((price) => Number(price) > 0);
  const refunds = Object.values(status.refund_issued).some((count) => count > 0);

  return [
    ...(event.requires_application
      ? [
          {
            title: "Applications",
            rows: [
              row("received", "Application received", "When someone applies", applicationReceived ? nothing : "Off"),
              row("accepted", "Accepted", decided, scheduled(release)),
              row("waitlisted", "Waitlisted", decided, scheduled(release)),
              row("rejected", "Not accepted", decided, scheduled(release)),
              row("offer_reminder", "Confirm your spot", "24 hours before the offer expires"),
            ],
          },
        ]
      : []),
    {
      title: "Registration",
      rows: [
        row("registration_confirmed", "Registration confirmed", "When someone registers"),
        row(
          "event_reminder",
          "Event reminder",
          "Before the event starts",
          event.reminder_schedule === "off" ? null : scheduled(nextReminderAt(event, now.getTime()))
        ),
        ...(paid || refunds ? [row("refund_issued", "Refund issued", "When a refund goes through")] : []),
      ],
    },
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
