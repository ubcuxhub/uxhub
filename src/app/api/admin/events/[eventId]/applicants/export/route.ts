import { withReviewState } from "@/features/admin/lib/application-review";
import { applicantColumns } from "@/features/admin/lib/csv-export/columns";
import { findExportEvent } from "@/features/admin/lib/csv-export/event";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { fetchApplicantExport } from "@/lib/supabase-helpers/applicant-export";

export function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  return respondWithCsv(request, {
    noun: "applicants",
    failureEvent: "admin.applicant_export_failed",
    load: async (db, ids) => {
      const event = await findExportEvent(db, (await context.params).eventId);
      if (!event) return null;

      const { applicants, questions } = await fetchApplicantExport(db, event.id, ids);
      const now = new Date();
      const rows = applicants.map((applicant) => withReviewState(applicant, now));
      return { name: `${event.slug}-applicants`, columns: applicantColumns(questions, rows), rows };
    },
  });
}
