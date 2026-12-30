import { parseEmailMessage } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import type { ParticipantLocation } from "@/lib/location";

import type { DbClient } from "./types";

/**
 * Event reminder emails (supabase/README.md, "Event reminder emails"): the
 * service-role functions behind `/api/internal/event-reminders`. The send
 * table lives in the private `event_reminders` schema, so these RPCs are the
 * only way in, and only for the service role.
 */

/** When reminders can go out, earliest first, as hours before the event starts. */
export const REMINDER_LEAD_HOURS = { "1w": 168, "3d": 72, "1d": 24, "2h": 2 } as const;

export type EventReminderKind = keyof typeof REMINDER_LEAD_HOURS;

export const EVENT_REMINDER_KINDS = Object.keys(REMINDER_LEAD_HOURS) as EventReminderKind[];

export function isEventReminderKind(value: unknown): value is EventReminderKind {
  return (EVENT_REMINDER_KINDS as readonly unknown[]).includes(value);
}

/** Which reminders an event's ticket holders get. */
export interface EventReminderChoice {
  enabled: boolean;
  /** Earliest first, never empty, and kept while reminders are off. */
  times: EventReminderKind[];
  /**
   * When each time was ticked, or reminders switched on, whichever is later. A
   * reminder that should have gone out before then isn't sent. No entry: it was
   * on from the start.
   */
  since: Partial<Record<EventReminderKind, string>>;
}

/** Service role only, like the rest of the event's email settings. */
export async function fetchEventReminderChoice(serviceClient: DbClient, eventId: string): Promise<EventReminderChoice> {
  const { data, error } = await serviceClient.rpc("event_reminder_choice", { p_event_id: eventId });
  if (error) throw error;
  const row = data?.[0];
  return {
    enabled: row?.enabled ?? false,
    times: (row?.times ?? ["1d"]).filter(isEventReminderKind),
    since: (row?.since ?? {}) as EventReminderChoice["since"],
  };
}

export interface ClaimedEventReminder {
  sendId: string;
  kind: EventReminderKind;
  /** Including this one; the fifth failure is the last. */
  attempts: number;
  ticketId: string;
  eventId: string;
  email: string;
  firstName: string;
  eventName: string;
  eventSlug: string;
  startsAt: string;
  endsAt: string | null;
  /** The holder's view of the first day's location, unrestricted. */
  location: ParticipantLocation | null;
  /** The event's message for its reminders; null sends the standard email. */
  message: EventDescription | null;
}

/** The most attempts a reminder gets before it is left unsent. */
export const MAX_EVENT_REMINDER_ATTEMPTS = 5;

function parseLocation(value: unknown): ParticipantLocation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const location = value as Record<string, unknown>;
  if (!["in_person", "online", "hybrid"].includes(location.type as string)) return null;
  const text = (key: string) => (typeof location[key] === "string" && location[key] ? (location[key] as string) : undefined);
  return {
    type: location.type as ParticipantLocation["type"],
    restricted: false,
    building: text("building"),
    room: text("room"),
    address: text("address"),
    map_url: text("map_url"),
  };
}

/**
 * Claims up to `limit` due reminders, as long as today's bulk emails, application
 * emails and event reminders together, stay within `dailyCap` (null: no cap;
 * see `getBulkEmailDailyCap`). `eventIds` narrows the claim and that count to
 * those events (tests use it so a seeded database's own due reminders stay put).
 */
export async function claimEventReminders(
  serviceClient: DbClient,
  limit: number,
  { dailyCap, eventIds }: { dailyCap: number | null; eventIds?: string[] }
): Promise<ClaimedEventReminder[]> {
  const { data, error } = await serviceClient.rpc("claim_event_reminders", {
    p_limit: limit,
    // The function returns only the times it is asked for.
    p_kinds: EVENT_REMINDER_KINDS,
    ...(eventIds ? { p_event_ids: eventIds } : {}),
    ...(dailyCap === null ? {} : { p_daily_cap: dailyCap }),
  });
  if (error) throw error;

  return (data ?? []).flatMap((row) => {
    if (!isEventReminderKind(row.kind) || !row.starts_at) return [];
    return [
      {
        sendId: row.send_id,
        kind: row.kind,
        attempts: row.attempts,
        ticketId: row.ticket_id,
        eventId: row.event_id,
        email: row.email,
        firstName: row.first_name,
        eventName: row.event_name,
        eventSlug: row.event_slug,
        startsAt: row.starts_at,
        endsAt: row.ends_at ?? null,
        location: parseLocation(row.location),
        // A malformed message must not hold back the reminder itself.
        message: parseEmailMessage(row.message) ?? null,
      },
    ];
  });
}

/**
 * Records a claimed reminder as sent, or as failed with a short code (never a
 * message), which hands it back for the next run until its fifth attempt.
 * Returns the attempts so far, or null when it was no longer claimed.
 */
export async function completeEventReminder(
  serviceClient: DbClient,
  sendId: string,
  outcome: { sent: true } | { sent: false; errorCode: string }
): Promise<number | null> {
  const { data, error } = await serviceClient.rpc("complete_event_reminder", {
    p_send_id: sendId,
    p_sent: outcome.sent,
    ...(outcome.sent ? {} : { p_error_code: outcome.errorCode }),
  });
  if (error) throw error;
  return data ?? null;
}

/**
 * Hands back claims the route never tried, without counting an attempt.
 * Returns how many it released.
 */
export async function releaseEventReminders(
  serviceClient: DbClient,
  sendIds: string[],
  reason: string
): Promise<number> {
  if (sendIds.length === 0) return 0;
  const { data, error } = await serviceClient.rpc("release_event_reminders", {
    p_send_ids: sendIds,
    p_reason: reason,
  });
  if (error) throw error;
  return data ?? 0;
}
