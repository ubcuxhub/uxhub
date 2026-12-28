import { ATTENDEE_COLUMNS } from "@/features/admin/lib/csv-export/columns";
import { findExportEvent } from "@/features/admin/lib/csv-export/event";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { slugify } from "@/lib/slug";
import { fetchAttendeeExport } from "@/lib/supabase-helpers/roster-export";
import { isUuid } from "@/lib/uuid";

/** The attendees `ids` names by ticket, with when each checked in to the agenda item. */
export function POST(
  request: Request,
  context: { params: Promise<{ eventId: string; itemId: string }> },
) {
  return respondWithCsv(request, {
    noun: "attendees",
    failureEvent: "admin.attendee_export_failed",
    load: async (db, ids) => {
      const { eventId, itemId } = await context.params;
      const event = isUuid(itemId) ? await findExportEvent(db, eventId) : null;
      const roster = event && (await fetchAttendeeExport(db, event.id, itemId.toLowerCase(), ids));
      if (!roster) return null;
      return {
        name: `${event.slug}-${slugify(roster.itemLabel)}-attendees`,
        columns: ATTENDEE_COLUMNS,
        rows: roster.attendees,
      };
    },
  });
}
