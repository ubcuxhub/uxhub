import { USER_COLUMNS } from "@/features/admin/lib/csv-export/columns";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { fetchUserExport } from "@/lib/supabase-helpers/user-export";

export function POST(request: Request) {
  return respondWithCsv(request, {
    noun: "users",
    failureEvent: "admin.user_export_failed",
    load: async (db, ids) => ({
      name: "uxhub-users",
      columns: USER_COLUMNS,
      rows: await fetchUserExport(db, ids),
    }),
  });
}
