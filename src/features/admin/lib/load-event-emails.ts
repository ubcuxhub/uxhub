import "server-only";

import { cache } from "react";

import { FLAGS } from "@/lib/flags";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchEventEmailSettings, fetchEventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { isReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import { fetchEventById } from "@/lib/supabase-helpers/events";

import { eventEmailContext } from "./event-email-preview";
import { eventEmailMessages, eventEmailRows, eventEmailsLocked, eventEmailsNotice } from "./event-emails";

/**
 * What the Emails tab shows of an event, or null when there is no such event.
 * The list (a layout) and the open email (its page) render in parallel from it;
 * `cache` makes that one read. Call it only after `requireAdmin()`: the
 * settings and send records behind it are the service role's alone.
 */
export const loadEventEmails = cache(async (eventId: string) => {
  const supabase = await createClient();
  const [event, settings, emailSettings, status] = await Promise.all([
    fetchEventById(supabase, eventId),
    fetchEventApplicationSettings(supabase, eventId),
    fetchEventEmailSettings(supabaseAdmin, eventId),
    fetchEventEmailStatus(supabaseAdmin, eventId),
  ]);
  if (!event) return null;

  const now = new Date();
  const applicationReceived = emailSettings?.application_received_enabled ?? true;
  return {
    context: eventEmailContext(event, settings, now),
    /** Only the emails this event can send. */
    rows: eventEmailRows({
      event,
      decisionsReleaseAt: settings?.decisions_release_at ?? null,
      applicationReceived,
      status,
      studentEvents: FLAGS.studentEvents,
      now,
    }),
    messages: eventEmailMessages(settings?.decision_messages, emailSettings?.messages),
    reminderSchedule: isReminderSchedule(event.reminder_schedule) ? event.reminder_schedule : ("off" as const),
    applicationReceived,
    notice: eventEmailsNotice(event, FLAGS.studentEvents, now),
    locked: eventEmailsLocked(event, now),
  };
});
