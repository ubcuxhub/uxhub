import type { DbClient } from "./types";
import { TABLES } from "./tables";
import type { EventDateLocationSettingsRow } from "@/lib/supabase/models";
import { parseDateLocationDraft, type EventDateLocationDraft } from "@/features/admin/lib/event-date-location";

/** Staff-only editor data. Never use this helper in a public or member payload. */
export async function fetchEventDateLocationSettings(client: DbClient, eventId: string): Promise<(Omit<EventDateLocationSettingsRow, "document"> & { document: EventDateLocationDraft }) | null> {
  const { data, error } = await client.from(TABLES.eventDateLocationSettings).select("*").eq("event_id", eventId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const document = parseDateLocationDraft(data.document);
  if (document.version === 2) {
    const sessions = await client.from(TABLES.checkInSessions).select("id, check_ins(id)").eq("event_id", eventId);
    if (sessions.error) throw sessions.error;
    const attended = new Set(sessions.data.filter(session => session.check_ins.length > 0).map(session => session.id));
    for (const day of document.dates) for (const item of day.items ?? []) item.attended = !!item.session_id && attended.has(item.session_id);
  }
  return { ...data, document, revision: data.revision };
}

/** `locked` mirrors the registration-mode lock in `guard_event_registration_settings`. */
export async function fetchEventRegistrationSettings(client: DbClient, eventId: string) {
  const [applications, purchases, counts] = await Promise.all([
    client.from(TABLES.eventApplications).select("id", { count: "exact", head: true }).eq("event_id", eventId).neq("status", "draft"),
    client.from(TABLES.purchases).select("status, amount_cents, refunded_cents").eq("event_id", eventId).in("status", ["pending", "authorized", "completed"]),
    client.rpc("event_seat_counts", { p_event_ids: [eventId] }),
  ]);
  if (applications.error) throw applications.error;
  if (purchases.error) throw purchases.error;
  if (counts.error) throw counts.error;
  const row = counts.data?.[0];
  const livePurchase = purchases.data.some(purchase => purchase.status !== "completed" || purchase.amount_cents === 0 || purchase.refunded_cents < purchase.amount_cents);
  return { locked: !!applications.count || !!row?.tickets || livePurchase, seats: (row?.tickets ?? 0) + (row?.held_offers ?? 0) };
}
