"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/guards";
import { DECISION_MESSAGE_LIMIT, isDecisionKind, isMessageTooLong, parseDecisionMessage, type DecisionKind } from "@/lib/decision-messages";
import type { EventDescription } from "@/lib/event-description";
import { errorFields, log } from "@/lib/log";
import type { Json } from "@/lib/supabase/database.types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  saveEventDecisionMessage,
  saveEventReminderSchedule,
  type EmailSettingSaveOutcome,
} from "@/lib/supabase-helpers/event-emails";
import { isReminderSchedule, type ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import { isUuid } from "@/lib/uuid";

export type SaveEventEmailResult = { ok: true } | { ok: false; error: string };

const SAVE_FAILED = "Couldn’t save. Try again.";

const REFUSALS: Record<Exclude<EmailSettingSaveOutcome, "saved">, string> = {
  conflict: "Someone else changed this since you opened it. Reload the page to see their version.",
  locked: "This event is over, so its emails can’t be changed.",
};

/** The value a page loaded, sent back as JSON. Undefined when it isn't JSON. */
function parseVersion(version: unknown): Json | undefined {
  if (typeof version !== "string") return undefined;
  try {
    return JSON.parse(version) as Json;
  } catch {
    return undefined;
  }
}

async function save(eventId: string, setting: string, write: () => Promise<EmailSettingSaveOutcome>): Promise<SaveEventEmailResult> {
  try {
    const outcome = await write();
    if (outcome !== "saved") return { ok: false, error: REFUSALS[outcome] };
    revalidatePath(`/admin/events/${eventId}/emails`);
    return { ok: true };
  } catch (error) {
    log.error("admin.event_email_save_failed", { eventId, setting, ...errorFields(error) });
    return { ok: false, error: SAVE_FAILED };
  }
}

/**
 * Saves the message in one of an event's emails, live at once for every email
 * not sent yet. A blank message goes back to the standard email. Refused when
 * someone else changed the message after `version` was loaded.
 */
export async function saveEventEmailMessageAction(input: {
  eventId: string;
  email: DecisionKind;
  message: EventDescription | null;
  version: string;
}): Promise<SaveEventEmailResult> {
  await requireAdmin();
  const { eventId, email } = input;
  const message = parseDecisionMessage(input.message);
  const expected = parseVersion(input.version);
  if (typeof eventId !== "string" || !isUuid(eventId) || !isDecisionKind(email) || message === undefined || expected === undefined) {
    return { ok: false, error: SAVE_FAILED };
  }
  if (isMessageTooLong(message)) {
    return { ok: false, error: `Messages must be ${DECISION_MESSAGE_LIMIT.toLocaleString("en-CA")} characters or fewer.` };
  }
  return save(eventId, email, () => saveEventDecisionMessage(supabaseAdmin, eventId, email, message, expected));
}

/** Saves when an event's reminders go out, unless someone else changed it first. */
export async function saveEventReminderScheduleAction(input: {
  eventId: string;
  schedule: ReminderSchedule;
  expected: ReminderSchedule;
}): Promise<SaveEventEmailResult> {
  await requireAdmin();
  const { eventId, schedule, expected } = input;
  if (typeof eventId !== "string" || !isUuid(eventId) || !isReminderSchedule(schedule) || !isReminderSchedule(expected)) {
    return { ok: false, error: SAVE_FAILED };
  }
  return save(eventId, "event_reminder", () => saveEventReminderSchedule(supabaseAdmin, eventId, schedule, expected));
}
