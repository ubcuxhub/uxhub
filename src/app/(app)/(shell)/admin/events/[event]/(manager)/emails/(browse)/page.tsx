import { resolveAdminEventId } from "@/features/admin/lib/resolve-event-param";
import { requireAdmin } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

/** The list alone: the layout renders it, and no email is open. A slug redirects to the ID. */
export default async function EventEmailsPage({ params }: { params: Promise<{ event: string }> }) {
  await requireAdmin();
  await resolveAdminEventId(await createClient(), (await params).event, "/emails");
  return null;
}
