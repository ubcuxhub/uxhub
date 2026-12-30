"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { requireAdmin } from "@/lib/auth/guards";
import { portalApplicationUrl, portalEventUrl } from "@/lib/email/application-templates";
import { EmailSendError, sendEmail } from "@/lib/email/client";
import { renderEmailCopy } from "@/lib/email/email-copy";
import { EMAIL_MESSAGE_LIMIT, hasMessage, isMessageEmail, isMessageTooLong, parseEmailMessage, type MessageEmail } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";
import { getHeadersOrigin } from "@/lib/http/request-origin";
import { errorFields, log } from "@/lib/log";
import type { Json } from "@/lib/supabase/database.types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  saveApplicationReceivedEnabled,
  saveEventEmailMessage,
  saveEventReminderSchedule,
  type EmailSettingSaveOutcome,
} from "@/lib/supabase-helpers/event-emails";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import { isReminderSchedule, type ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import { isUuid } from "@/lib/uuid";

import { eventEmailContext, eventEmailCopy } from "./lib/event-email-preview";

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
    // The list is a layout, with the open email's panel below it.
    revalidatePath(`/admin/events/${eventId}/emails`, "layout");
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
  email: MessageEmail;
  message: EventDescription | null;
  version: string;
}): Promise<SaveEventEmailResult> {
  await requireAdmin();
  const { eventId, email } = input;
  const message = parseEmailMessage(input.message);
  const expected = parseVersion(input.version);
  if (typeof eventId !== "string" || !isUuid(eventId) || !isMessageEmail(email) || message === undefined || expected === undefined) {
    return { ok: false, error: SAVE_FAILED };
  }
  if (isMessageTooLong(message)) {
    return { ok: false, error: `Messages must be ${EMAIL_MESSAGE_LIMIT.toLocaleString("en-CA")} characters or fewer.` };
  }
  return save(eventId, email, () => saveEventEmailMessage(supabaseAdmin, eventId, email, message, expected));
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

/**
 * Turns "Application received" on or off, unless someone else changed it first.
 * Off also stops the ones waiting for a retry.
 */
export async function saveApplicationReceivedAction(input: {
  eventId: string;
  enabled: boolean;
  expected: boolean;
}): Promise<SaveEventEmailResult> {
  await requireAdmin();
  const { eventId, enabled, expected } = input;
  if (typeof eventId !== "string" || !isUuid(eventId) || typeof enabled !== "boolean" || typeof expected !== "boolean") {
    return { ok: false, error: SAVE_FAILED };
  }
  return save(eventId, "received", () => saveApplicationReceivedEnabled(supabaseAdmin, eventId, enabled, expected));
}

export type TestEventEmailResult = { ok: true; sentTo: string } | { ok: false; error: string };

const SEND_FAILED = "Couldn’t send the test email. Try again.";

/**
 * Sends one of the event's emails as it is on screen, saved or not, to the
 * signed-in exec and nobody else: the address is never taken from the input.
 * It touches no application, ticket or delivery record.
 */
export async function sendTestEventEmailAction(input: {
  eventId: string;
  email: MessageEmail;
  message: EventDescription | null;
  /** The reminder choice on screen, which may not be saved yet. Defaults to the stored one. */
  reminderSchedule?: ReminderSchedule;
}): Promise<TestEventEmailResult> {
  const user = await requireAdmin();
  if (!user.email) return { ok: false, error: "Your account has no email address." };

  const { eventId, email, reminderSchedule } = input;
  const message = parseEmailMessage(input.message);
  if (
    typeof eventId !== "string" ||
    !isUuid(eventId) ||
    !isMessageEmail(email) ||
    message === undefined ||
    (reminderSchedule !== undefined && !isReminderSchedule(reminderSchedule))
  ) {
    return { ok: false, error: SEND_FAILED };
  }
  if (isMessageTooLong(message)) return { ok: false, error: "Shorten the message before sending a test." };

  try {
    const [event, settings] = await Promise.all([
      fetchEventById(supabaseAdmin, eventId),
      fetchEventApplicationSettings(supabaseAdmin, eventId),
    ]);
    const origin = getHeadersOrigin(await headers());
    if (!event || !origin) return { ok: false, error: SEND_FAILED };
    const context = eventEmailContext(
      reminderSchedule ? { ...event, reminder_schedule: reminderSchedule } : event,
      settings,
      new Date()
    );
    const { subject, html } = renderEmailCopy(eventEmailCopy(email, context, user, hasMessage(message)), {
      message,
      buttonUrl: (email === "received" ? portalApplicationUrl : portalEventUrl)(origin, context.slug),
    });
    const sent = await sendEmail({ html, subject: `[Test] ${subject}`, to: user.email });
    // No RESEND_API_KEY, as in local development.
    if (!sent) return { ok: false, error: "Email isn’t set up in this environment." };
    return { ok: true, sentTo: user.email };
  } catch (error) {
    log.warn("admin.test_event_email_failed", {
      userId: user.id,
      ...(error instanceof EmailSendError ? { code: error.code } : errorFields(error)),
    });
    return { ok: false, error: SEND_FAILED };
  }
}
