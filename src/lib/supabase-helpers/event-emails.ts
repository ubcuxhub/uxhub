import { parseEmailMessage, type MessageEmail, type SettingsMessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { Json } from "@/lib/supabase/database.types";
import type { EventEmailSettingsRow } from "@/lib/supabase/models";

import type { EventReminderKind } from "./event-reminders";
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

/** The emails an event can't switch off. The database refuses it too. */
export const ALWAYS_ON_EMAILS = ["accepted", "registration_confirmed", "refund_issued"] as const satisfies readonly EventEmail[];

export function isAlwaysOn(email: EventEmail): email is (typeof ALWAYS_ON_EMAILS)[number] {
  return (ALWAYS_ON_EMAILS as readonly EventEmail[]).includes(email);
}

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

/** What one email's panel saves, all of it together. */
export interface EventEmailChange {
  enabled: boolean;
  /** For the event reminder only. Empty while it is off keeps the stored times. */
  times?: EventReminderKind[];
  message: EventDescription | null;
}

/** `conflict`: someone changed the email after the page loaded. `locked`: the event is over or gone. */
export type EventEmailSaveOutcome = "saved" | "conflict" | "locked";

/**
 * Saves an email's switch, reminder times and message in one step, if what is
 * stored is still `expected`: `{ enabled, message }`, plus `times` for the
 * reminder. Otherwise nothing changes.
 */
export async function saveEventEmail(
  serviceClient: DbClient,
  eventId: string,
  email: MessageEmail,
  { enabled, times, message }: EventEmailChange,
  expected: Json
): Promise<EventEmailSaveOutcome> {
  const { data, error } = await serviceClient.rpc("save_event_email", {
    p_event_id: eventId,
    p_email: email,
    p_enabled: enabled,
    p_times: times ?? [],
    p_message: message as unknown as Json,
    p_expected: expected,
  });
  if (error?.hint === "EVENT_HISTORY_LOCKED" || error?.hint === "EVENT_NOT_FOUND") return "locked";
  if (error) throw error;
  return data ? "saved" : "conflict";
}

/**
 * Whether an email a job claimed should still go: not once it was switched off,
 * even if it is on again. Ask right before sending.
 */
export async function isClaimedEmailStillOn(serviceClient: DbClient, claimId: string): Promise<boolean> {
  const { data, error } = await serviceClient.rpc("claimed_email_still_on", { p_claim_id: claimId });
  if (error) throw error;
  return data ?? false;
}
