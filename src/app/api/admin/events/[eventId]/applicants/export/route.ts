import { withReviewState } from "@/features/admin/lib/application-review";
import { applicantColumns } from "@/features/admin/lib/csv-export/columns";
import { respondWithCsv } from "@/features/admin/lib/csv-export/respond";
import { slugify } from "@/lib/slug";
import { fetchApplicantExport } from "@/lib/supabase-helpers/applicant-export";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import { isUuid } from "@/lib/uuid";

export function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  return respondWithCsv(request, {
    noun: "applicants",
    failureEvent: "admin.applicant_export_failed",
    load: async (db, ids) => {
      const { eventId } = await context.params;
      const event = isUuid(eventId) ? await fetchEventById(db, eventId) : null;
      if (!event) return null;

      const { applicants, questions } = await fetchApplicantExport(db, event.id, ids);
      const now = new Date();
      const rows = applicants.map((applicant) => withReviewState(applicant, now));
      return {
        // A draft may have no slug yet.
        name: `${slugify(event.slug ?? event.name)}-applicants`,
        columns: applicantColumns(questions, rows),
        rows,
      };
    },
  });
}
