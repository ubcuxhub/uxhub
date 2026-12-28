import { isDecisionKind, parseEmailMessage, type MessageEmail, type SettingsMessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { Json } from "@/lib/supabase/database.types";
import type { EventEmailSettingsRow } from "@/lib/supabase/models";

import type { ReminderSchedule } from "./event-reminders";
import { TABLES } from "./tables";
import type { DbClient } from "./types";

/**
 * The event manager's Emails tab (supabase/README.md, "Event emails tab").
 * Every function here is service role only: call it after `requireAdmin()`.
 */

/** Every email an event can send, by its name in `event_email_status`. */
export const EVENT_EMAILS = [
  "received",
  "accepted",
  "waitlisted",
  "rejected",
  "offer_reminder",
  "registration_confirmed",
  "event_reminder",
  "refund_issued",
] as const;
export type EventEmail = (typeof EVENT_EMAILS)[number];

export interface EventEmailCounts {
  /** Handed to the email provider, which doesn't prove it arrived. */
  sent: number;
  /** Due, sending now, or waiting for another try. */
  waiting: number;
  /** Never sent, and won't be tried again. */
  failed: number;
}

export type EventEmailStatus = Record<EventEmail, EventEmailCounts>;

/** How many of each of the event's emails were sent, are waiting or failed. */
export async function fetchEventEmailStatus(serviceClient: DbClient, eventId: string): Promise<EventEmailStatus> {
  const { data, error } = await serviceClient.rpc("event_email_status", { p_event_id: eventId });
  if (error) throw error;
  const rows = new Map((data ?? []).map((row) => [row.email, row]));
  return Object.fromEntries(
    EVENT_EMAILS.map((email) => {
      const row = rows.get(email);
      return [email, { sent: row?.sent ?? 0, waiting: row?.waiting ?? 0, failed: row?.failed ?? 0 }];
    })
  ) as EventEmailStatus;
}

/** What the daily cap has counted since midnight UTC, across all events. */
export async function fetchBulkEmailsUsedToday(serviceClient: DbClient): Promise<number> {
  const { data, error } = await serviceClient.rpc("bulk_emails_used_today");
  if (error) throw error;
  return data ?? 0;
}

/** The event's email settings, or null while it uses the defaults: no messages, everything on. */
export async function fetchEventEmailSettings(serviceClient: DbClient, eventId: string): Promise<EventEmailSettingsRow | null> {
  const { data, error } = await serviceClient.from(TABLES.eventEmailSettings).select("*").eq("event_id", eventId).maybeSingle();
  if (error) throw error;
  return data;
}

/** One email's message, read as it is sent. Null sends the standard email, as a malformed message does. */
export async function fetchEventEmailMessage(
  serviceClient: DbClient,
  eventId: string,
  email: SettingsMessageEmail
): Promise<EventDescription | null> {
  const messages = (await fetchEventEmailSettings(serviceClient, eventId))?.messages;
  return parseEmailMessage((messages as Record<string, unknown> | undefined)?.[email]) ?? null;
}

/** `conflict`: someone changed the value after the page loaded. `locked`: the event is over or gone. */
export type EmailSettingSaveOutcome = "saved" | "conflict" | "locked";

function saveOutcome({ data, error }: { data: boolean | null; error: { hint?: string } | null }): EmailSettingSaveOutcome {
  if (error?.hint === "EVENT_HISTORY_LOCKED" || error?.hint === "EVENT_NOT_FOUND") return "locked";
  if (error) throw error;
  return data ? "saved" : "conflict";
}

/** Saves one email's message, if the stored one is still `expected`. */
export async function saveEventEmailMessage(
  serviceClient: DbClient,
  eventId: string,
  email: MessageEmail,
  message: EventDescription | null,
  expected: Json
): Promise<EmailSettingSaveOutcome> {
  const values = { p_event_id: eventId, p_message: message as unknown as Json, p_expected: expected };
  return saveOutcome(
    isDecisionKind(email)
      ? await serviceClient.rpc("save_event_decision_message", { ...values, p_kind: email })
      : await serviceClient.rpc("save_event_email_message", { ...values, p_email: email })
  );
}

/** Switches the "Application received" email on or off, if it is still `expected`. */
export async function saveApplicationReceivedEnabled(
  serviceClient: DbClient,
  eventId: string,
  enabled: boolean,
  expected: boolean
): Promise<EmailSettingSaveOutcome> {
  return saveOutcome(
    await serviceClient.rpc("save_event_application_received", {
      p_event_id: eventId,
      p_enabled: enabled,
      p_expected: expected,
    })
  );
}

/** Saves the event's reminder choice, if the stored one is still `expected`. */
export async function saveEventReminderSchedule(
  serviceClient: DbClient,
  eventId: string,
  schedule: ReminderSchedule,
  expected: ReminderSchedule
): Promise<EmailSettingSaveOutcome> {
  return saveOutcome(
    await serviceClient.rpc("save_event_reminder_schedule", {
      p_event_id: eventId,
      p_schedule: schedule,
      p_expected: expected,
    })
  );
}
