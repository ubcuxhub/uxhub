import { TEAM_MEMBER_COLUMNS } from "@/features/admin/lib/csv-export/columns";
import { findExportEvent } from "@/features/admin/lib/csv-export/event";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { fetchTeamExport } from "@/lib/supabase-helpers/roster-export";

export function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  return respondWithCsv(request, {
    noun: "teams",
    failureEvent: "admin.team_export_failed",
    load: async (db, ids) => {
      const event = await findExportEvent(db, (await context.params).eventId);
      if (!event) return null;
      return {
        name: `${event.slug}-teams`,
        columns: TEAM_MEMBER_COLUMNS,
        rows: await fetchTeamExport(db, event.id, ids),
      };
    },
  });
}
