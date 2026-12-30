import "server-only";

import { cache } from "react";

import { getBulkEmailDailyCap } from "@/lib/email/bulk-cap";
import { FLAGS } from "@/lib/flags";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchEventEmailSettings, fetchEventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { fetchEventReminderChoice } from "@/lib/supabase-helpers/event-reminders";
import { fetchEventSeatCounts } from "@/lib/supabase-helpers/event-tickets";
import { fetchEventById } from "@/lib/supabase-helpers/events";

import { eventEmailContext } from "./event-email-preview";
import { eventEmailRows, eventEmailSettings, eventEmailsLocked, eventEmailsNotice, reminderCapWarning } from "./event-emails";

/**
 * What the Emails tab shows of an event, or null when there is no such event.
 * The list (a layout) and the open email (its page) render in parallel from it;
 * `cache` makes that one read. Call it only after `requireAdmin()`: the
 * settings and send records behind it are the service role's alone.
 */
export const loadEventEmails = cache(async (eventId: string) => {
  const supabase = await createClient();
  const [event, applicationSettings, emailSettings, reminder, status, seats] = await Promise.all([
    fetchEventById(supabase, eventId),
    fetchEventApplicationSettings(supabase, eventId),
    fetchEventEmailSettings(supabaseAdmin, eventId),
    fetchEventReminderChoice(supabaseAdmin, eventId),
    fetchEventEmailStatus(supabaseAdmin, eventId),
    fetchEventSeatCounts(supabase, [eventId]),
  ]);
  if (!event) return null;

  const now = new Date();
  const settings = eventEmailSettings(applicationSettings?.decision_messages, emailSettings, reminder);
  return {
    context: eventEmailContext(event, applicationSettings, now),
    /** Only the emails this event can send. */
    rows: eventEmailRows({
      event,
      decisionsReleaseAt: applicationSettings?.decisions_release_at ?? null,
      settings,
      status,
      studentEvents: FLAGS.studentEvents,
      now,
    }),
    settings,
    capWarning: reminderCapWarning(seats.get(eventId)?.tickets ?? 0, getBulkEmailDailyCap()),
    /** So the server and the browser agree on which reminder times have passed. */
    now: now.getTime(),
    notice: eventEmailsNotice(event, FLAGS.studentEvents, now),
    locked: eventEmailsLocked(event, now),
  };
});
