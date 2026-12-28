import { slugify } from "@/lib/slug";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import type { DbClient } from "@/lib/supabase-helpers/types";
import { isUuid } from "@/lib/uuid";

/** The event an export's URL names, with the slug its file starts with, or null when there is none. */
export async function findExportEvent(
  db: DbClient,
  eventId: string,
): Promise<{ id: string; slug: string } | null> {
  const event = isUuid(eventId) ? await fetchEventById(db, eventId) : null;
  // A draft may have no slug yet.
  return event && { id: event.id, slug: slugify(event.slug ?? event.name) };
}
