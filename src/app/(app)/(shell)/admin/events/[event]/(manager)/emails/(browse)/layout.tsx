import { notFound } from "next/navigation";

import { RecordFrame } from "@/components/shared/RecordDrawer";
import { EventEmails } from "@/features/admin/components/event-manager/EventEmails";
import { EventEmailsProvider } from "@/features/admin/components/event-manager/EventEmailsProvider";
import { describeBulkUsage } from "@/features/admin/lib/event-emails";
import { loadEventEmails } from "@/features/admin/lib/load-event-emails";
import { requireAdmin } from "@/lib/auth/guards";
import { getBulkEmailDailyCap } from "@/lib/email/bulk-cap";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fetchBulkEmailsUsedToday } from "@/lib/supabase-helpers/event-emails";
import { fetchEventBySlug } from "@/lib/supabase-helpers/events";
import { isUuid } from "@/lib/uuid";

/**
 * The event manager's Emails tab (`/admin/events/<id>/emails`,
 * docs/event-emails.md): every email the event sends and how many went out. A
 * layout, so the list stays mounted while an email (`[email]/page.tsx`) opens
 * in a drawer over it.
 *
 * In the `(browse)` group so the tab's `loading.tsx` and `error.tsx`, beside
 * the group, cover the list too.
 */
export default async function EventEmailsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ event: string }>;
}) {
  await requireAdmin();
  const { event: eventId } = await params;
  if (!isUuid(eventId)) {
    // A slug: the page redirects to the ID with its own path.
    if (!(await fetchEventBySlug(await createClient(), eventId))) notFound();
    return children;
  }

  const [emails, usedToday] = await Promise.all([loadEventEmails(eventId), fetchBulkEmailsUsedToday(supabaseAdmin)]);
  if (!emails) notFound();

  const listHref = `/admin/events/${eventId}/emails`;
  return (
    <EventEmailsProvider eventId={eventId}>
      <EventEmails
        listHref={listHref}
        rows={emails.rows}
        messages={emails.messages}
        notice={emails.notice}
        usage={describeBulkUsage(usedToday, getBulkEmailDailyCap(), new Date())}
      />
      <RecordFrame listHref={listHref} morph={false}>{children}</RecordFrame>
    </EventEmailsProvider>
  );
}
