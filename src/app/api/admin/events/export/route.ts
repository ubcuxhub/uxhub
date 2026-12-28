import { EVENT_COLUMNS } from "@/features/admin/lib/csv-export/columns";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { fetchEventExport } from "@/lib/supabase-helpers/admin-events";

export function POST(request: Request) {
  return respondWithCsv(request, {
    noun: "events",
    failureEvent: "admin.event_export_failed",
    load: async (db, ids) => ({
      name: "uxhub-events",
      columns: EVENT_COLUMNS,
      rows: await fetchEventExport(db, ids),
    }),
  });
}
