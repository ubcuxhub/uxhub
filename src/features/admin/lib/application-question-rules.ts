import type { ApplicationQuestionTemplate } from "@/features/events/types";

/**
 * What a saved application question may still change to once applications are
 * open (the first one has been submitted). The database enforces the same
 * rules, in `guard_locked_application_question`, with the same wording; the
 * builder disables what can't change and says why, rather than waiting for a
 * save to be refused.
 */
export const APPLICATIONS_OPEN_NOTICE =
  "Applications are open, so a few changes are limited to keep submitted answers valid. UX Hub execs can still reword questions, reorder them, add new ones, change which are required, change limits, add options and retire questions. A new requirement or limit applies to drafts and new applications; submitted ones aren't re-checked. Response types and existing options can't change. Retired questions are hidden from applicants and stay in review.";

export const TYPE_LOCKED_REASON =
  "The response type can't change after applications open.";
export const OPTIONS_LOCKED_REASON =
  "Existing options can't be changed or removed. New options can be added.";
export const NEWLY_REQUIRED_REASON =
  "Applies to drafts and new applications. Submitted applications aren't re-checked.";
export const TIGHTER_LIMIT_REASON =
  "Applies to drafts and new applications. Submitted applications aren't re-checked, and a draft over the limit must be shortened before it is submitted.";

/** The saved version of a question, when it has been saved. */
export function savedQuestion(
  saved: readonly ApplicationQuestionTemplate[],
  question: ApplicationQuestionTemplate
): ApplicationQuestionTemplate | undefined {
  return question.id ? saved.find((row) => row.id === question.id) : undefined;
}

/** Whether a saved question's character limit is being lowered or newly set. */
export function limitTightened(
  question: ApplicationQuestionTemplate,
  saved: ApplicationQuestionTemplate | undefined
): boolean {
  if (!saved || question.max_char_limit === "") return false;
  return saved.max_char_limit === "" || question.max_char_limit < saved.max_char_limit;
}

/** How many leading options are saved, and so fixed. */
export function lockedOptionCount(
  saved: ApplicationQuestionTemplate | undefined
): number {
  return saved?.response_options.length ?? 0;
}
