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
import { isAlwaysOn, saveEventEmail, type EventEmailSaveOutcome } from "@/lib/supabase-helpers/event-emails";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import { isEventReminderKind, type EventReminderKind } from "@/lib/supabase-helpers/event-reminders";
import { isUuid } from "@/lib/uuid";

import { eventEmailContext, eventEmailCopy } from "./lib/event-email-preview";

export type SaveEventEmailResult = { ok: true } | { ok: false; error: string };

const SAVE_FAILED = "Couldn’t save. Try again.";

const REFUSALS: Record<Exclude<EventEmailSaveOutcome, "saved">, string> = {
  conflict: "Someone else changed this email since you opened it, so nothing was saved. Reload the page to see their version.",
  locked: "This event is over, so its emails can’t be changed.",
};

/** What a page loaded, sent back as JSON. Undefined when it isn't JSON. */
function parseVersion(version: unknown): Json | undefined {
  if (typeof version !== "string") return undefined;
  try {
    return JSON.parse(version) as Json;
  } catch {
    return undefined;
  }
}

/**
 * Saves one of an event's emails: whether it goes out, a reminder's times and
 * its message, together or not at all. Live at once for every email not sent
 * yet. A blank message goes back to the standard email. Refused when someone
 * else changed the email after `version` was loaded.
 */
export async function saveEventEmailAction(input: {
  eventId: string;
  email: MessageEmail;
  enabled: boolean;
  /** For the event reminder only. */
  times?: EventReminderKind[];
  message: EventDescription | null;
  version: string;
}): Promise<SaveEventEmailResult> {
  await requireAdmin();
  const { eventId, email, enabled, times = [] } = input;
  const message = parseEmailMessage(input.message);
  const expected = parseVersion(input.version);
  if (
    typeof eventId !== "string" ||
    !isUuid(eventId) ||
    !isMessageEmail(email) ||
    typeof enabled !== "boolean" ||
    !Array.isArray(times) ||
    !times.every(isEventReminderKind) ||
    message === undefined ||
    expected === undefined
  ) {
    return { ok: false, error: SAVE_FAILED };
  }
  if (!enabled && isAlwaysOn(email)) return { ok: false, error: "This email is always on." };
  if (email === "event_reminder" && enabled && times.length === 0) {
    return { ok: false, error: "Choose at least one reminder time." };
  }
  if (isMessageTooLong(message)) {
    return { ok: false, error: `Messages must be ${EMAIL_MESSAGE_LIMIT.toLocaleString("en-CA")} characters or fewer.` };
  }

  try {
    const outcome = await saveEventEmail(supabaseAdmin, eventId, email, { enabled, times, message }, expected);
    if (outcome !== "saved") return { ok: false, error: REFUSALS[outcome] };
    // The list is a layout, with the open email's panel below it.
    revalidatePath(`/admin/events/${eventId}/emails`, "layout");
    return { ok: true };
  } catch (error) {
    log.error("admin.event_email_save_failed", { eventId, email, ...errorFields(error) });
    return { ok: false, error: SAVE_FAILED };
  }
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
  /** Which event reminder is on screen. */
  reminder?: EventReminderKind;
}): Promise<TestEventEmailResult> {
  const user = await requireAdmin();
  if (!user.email) return { ok: false, error: "Your account has no email address." };

  const { eventId, email, reminder } = input;
  const message = parseEmailMessage(input.message);
  if (
    typeof eventId !== "string" ||
    !isUuid(eventId) ||
    !isMessageEmail(email) ||
    message === undefined ||
    (reminder !== undefined && !isEventReminderKind(reminder))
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
    const context = eventEmailContext(event, settings, new Date());
    const { subject, html } = renderEmailCopy(eventEmailCopy(email, context, user, hasMessage(message), reminder), {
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
