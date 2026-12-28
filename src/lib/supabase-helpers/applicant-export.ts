import type { EventApplicationQuestionRow } from "@/lib/supabase/models";

import { assertAdminClient } from "./admin-access";
import { fetchAllPages } from "./all-pages";
import { fetchInBatches, inIdOrder } from "./by-ids";
import {
  fetchApplicationQuestions,
  fetchEventApplicationSummaries,
  type ApplicationSummary,
} from "./event-applications";
import { TABLES } from "./tables";
import type { DbClient } from "./types";

/** An applicant with their stored answers, by question id. */
export type ApplicantExportRecord = ApplicationSummary & {
  responses: ReadonlyMap<string, string>;
};

/**
 * The applicants `applicationIds` names, in that order, with their answers,
 * and the event's questions. The ids are only picked out of the event's own
 * submitted applications, so another event's application or a draft is skipped
 * whatever the caller sends. Reviewer notes are never read.
 */
export async function fetchApplicantExport(
  supabase: DbClient,
  eventId: string,
  applicationIds: readonly string[]
): Promise<{ applicants: ApplicantExportRecord[]; questions: EventApplicationQuestionRow[] }> {
  await assertAdminClient(supabase);
  const [summaries, questions] = await Promise.all([
    fetchEventApplicationSummaries(supabase, eventId),
    fetchApplicationQuestions(supabase, eventId),
  ]);
  const selected = inIdOrder(applicationIds, summaries, (summary) => summary.applicationId);

  const responses = await fetchInBatches(
    selected.map((summary) => summary.applicationId),
    (batch) =>
      fetchAllPages((from, to) =>
        supabase
          .from(TABLES.eventApplicationResponses)
          .select("application_id, event_application_question_id, response")
          .in("application_id", batch)
          .order("id")
          .range(from, to)
      )
  );
  const byApplication = new Map<string, Map<string, string>>();
  for (const row of responses) {
    if (row.response === null) continue;
    const answers = byApplication.get(row.application_id) ?? new Map<string, string>();
    answers.set(row.event_application_question_id, row.response);
    byApplication.set(row.application_id, answers);
  }

  return {
    questions,
    applicants: selected.map((summary) => ({
      ...summary,
      responses: byApplication.get(summary.applicationId) ?? new Map(),
    })),
  };
}
