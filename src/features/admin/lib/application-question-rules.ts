import type { ApplicationQuestionTemplate } from "@/features/events/types";

/**
 * What a saved application question may still change to once applications are
 * open (the first one has been submitted). The database enforces the same
 * rules, in `guard_locked_application_question`, with the same wording; the
 * builder disables what can't change and says why, rather than waiting for a
 * save to be refused.
 */
export const APPLICATIONS_OPEN_NOTICE =
  "Applications are open, so a few changes are limited to keep submitted answers valid. UX Hub execs can still reword questions, reorder them, add new ones, change which are required, raise a character limit, add options and retire questions. Retired questions are hidden from applicants and stay in review.";

export const TYPE_LOCKED_REASON =
  "The response type can't change after applications open.";
export const NO_NEW_LIMIT_REASON =
  "Answers have no limit yet, so one can't be added after applications open.";
export const RAISE_LIMIT_REASON = "The limit can only be raised or cleared.";
export const OPTIONS_LOCKED_REASON =
  "Existing options can't be changed or removed. New options can be added.";
export const NEWLY_REQUIRED_REASON =
  "Applies to drafts and new applications. Submitted applications aren't re-checked.";

/** The saved version of a question, when it has been saved. */
export function savedQuestion(
  saved: readonly ApplicationQuestionTemplate[],
  question: ApplicationQuestionTemplate
): ApplicationQuestionTemplate | undefined {
  return question.id ? saved.find((row) => row.id === question.id) : undefined;
}

/** The inline problem with a lowered or newly added character limit, if any. */
export function characterLimitIssue(
  question: ApplicationQuestionTemplate,
  saved: ApplicationQuestionTemplate | undefined
): string | null {
  if (!saved || question.max_char_limit === "") return null;
  if (saved.max_char_limit === "") return NO_NEW_LIMIT_REASON;
  return question.max_char_limit < saved.max_char_limit
    ? `Existing answers would no longer fit: you can only raise the character limit, which is ${saved.max_char_limit}.`
    : null;
}

/** How many leading options are saved, and so fixed. */
export function lockedOptionCount(
  saved: ApplicationQuestionTemplate | undefined
): number {
  return saved?.response_options.length ?? 0;
}
