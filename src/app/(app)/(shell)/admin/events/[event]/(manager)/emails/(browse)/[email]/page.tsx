import { notFound } from "next/navigation";

import { EventEmailPanel } from "@/features/admin/components/event-manager/EventEmailPanel";
import { loadEventEmails } from "@/features/admin/lib/load-event-emails";
import { resolveAdminEventId } from "@/features/admin/lib/resolve-event-param";
import { requireAdmin } from "@/lib/auth/guards";
import { isMessageEmail } from "@/lib/email-messages";
import { createClient } from "@/lib/supabase/server";

/**
 * One of the event's emails, in the drawer the Emails tab's layout opens over
 * the list. A 404 for a name that isn't an email, or one this event can't send.
 */
export default async function EventEmailPage({ params }: { params: Promise<{ event: string; email: string }> }) {
  await requireAdmin();
  const { event: eventParam, email: emailParam } = await params;
  const eventId = await resolveAdminEventId(await createClient(), eventParam, `/emails/${encodeURIComponent(emailParam)}`);

  const emails = await loadEventEmails(eventId);
  const row = emails?.rows.find(({ email }) => email === emailParam);
  if (!emails || !row) notFound();

  const { email, name } = row;
  return (
    <EventEmailPanel
      key={email}
      context={emails.context}
      email={email}
      title={name}
      message={isMessageEmail(email) ? emails.messages[email] : null}
      reminderSchedule={emails.reminderSchedule}
      applicationReceived={emails.applicationReceived}
      locked={emails.locked}
    />
  );
}
