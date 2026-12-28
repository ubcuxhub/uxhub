import { notFound } from "next/navigation";

import { EventEmails } from "@/features/admin/components/event-manager/EventEmails";
import {
  describeBulkUsage,
  eventEmailGroups,
  eventEmailMessages,
  eventEmailsLocked,
  eventEmailsNotice,
} from "@/features/admin/lib/event-emails";
import { resolveAdminEventId } from "@/features/admin/lib/resolve-event-param";
import { requireAdmin } from "@/lib/auth/guards";
import { getBulkEmailDailyCap } from "@/lib/email/bulk-cap";
import { FLAGS } from "@/lib/flags";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchEventApplicationSettings } from "@/lib/supabase-helpers/event-application-settings";
import { fetchBulkEmailsUsedToday, fetchEventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { isReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import { fetchEventById } from "@/lib/supabase-helpers/events";

/**
 * The event manager's Emails tab (`/admin/events/<id>/emails`,
 * docs/event-emails.md): every email the event sends, how many went out, and
 * the messages and reminder choice execs can change.
 */
export default async function EventEmailsPage({
  params,
}: {
  params: Promise<{ event: string }>;
}) {
  await requireAdmin();
  const { event: eventParam } = await params;
  const supabase = await createClient();
  const eventId = await resolveAdminEventId(supabase, eventParam, "/emails");

  const [event, settings, status, usedToday] = await Promise.all([
    fetchEventById(supabase, eventId),
    fetchEventApplicationSettings(supabase, eventId),
    // The send records are private, so these two are service-role functions.
    fetchEventEmailStatus(supabaseAdmin, eventId),
    fetchBulkEmailsUsedToday(supabaseAdmin),
  ]);
  if (!event) notFound();

  const now = new Date();
  const deadline = settings?.confirmation_deadline;
  return (
    <EventEmails
      eventId={eventId}
      event={{
        name: event.name,
        slug: event.configured_slug ?? event.slug,
        confirmationDeadline: deadline ? new Date(deadline).toISOString() : null,
      }}
      groups={eventEmailGroups({
        event,
        decisionsReleaseAt: settings?.decisions_release_at ?? null,
        status,
        studentEvents: FLAGS.studentEvents,
        now,
      })}
      messages={eventEmailMessages(settings?.decision_messages)}
      reminderSchedule={isReminderSchedule(event.reminder_schedule) ? event.reminder_schedule : "off"}
      notice={eventEmailsNotice(event, FLAGS.studentEvents, now)}
      usage={describeBulkUsage(usedToday, getBulkEmailDailyCap(), now)}
      locked={eventEmailsLocked(event, now)}
    />
  );
}
