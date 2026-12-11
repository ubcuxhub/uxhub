import { Badge } from "@/components/ui/badge";
import { applicationFileName } from "@/lib/application-response";
import { formatTimestamp } from "@/lib/date";

import type { ApplicationAnswers, ApplicationQuestion } from "../lib/application-form";
import { QuestionText, questionAnchorId } from "./fields/shared";

interface ApplicationAnswersReadOnlyProps {
  questions: readonly ApplicationQuestion[];
  answers: ApplicationAnswers;
  /** Signed download links for file answers, keyed by question id. */
  fileLinks?: Record<string, string>;
  /**
   * When the application was submitted. A question created after it was never
   * put to the applicant, which review says rather than "Not answered".
   */
  submittedAt?: string | null;
}

/**
 * A submitted application's answers, as text. Nothing here can be edited.
 * Each answer sits in a grey panel under a quieter question, so a reviewer's
 * eye can run down the answers alone.
 */
export function ApplicationAnswersReadOnly({
  questions,
  answers,
  fileLinks = {},
  submittedAt,
}: ApplicationAnswersReadOnlyProps) {
  return (
    <div className="flex flex-col gap-6">
      {questions.map((question, index) => (
        <div
          key={question.id}
          id={questionAnchorId(question.id)}
          className="flex max-w-prose flex-col gap-2"
        >
          <p className="text-small font-medium text-muted-foreground">
            <QuestionText number={index + 1} question={question} />
            {question.retired_at ? (
              <Badge variant="neutral" className="ml-2 align-middle">
                Retired
              </Badge>
            ) : null}
          </p>
          {question.content_edited_at ? (
            <p
              className="w-fit text-small text-muted-foreground"
              title={`Reworded ${formatTimestamp(question.content_edited_at)}`}
            >
              Edited after applications opened
            </p>
          ) : null}
          <div className="rounded-lg bg-section px-4 py-3">
            <Answer
              notAsked={askedAfter(question, submittedAt)}
              question={question}
              value={answers[question.id]}
              fileLink={fileLinks[question.id]}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Whether the question was created after the application was submitted. */
function askedAfter(
  question: ApplicationQuestion,
  submittedAt: string | null | undefined
): boolean {
  if (!submittedAt || !question.created_at) return false;
  return Date.parse(question.created_at) > Date.parse(submittedAt);
}

function Answer({
  question,
  value,
  fileLink,
  notAsked,
}: {
  notAsked: boolean;
  question: ApplicationQuestion;
  value: ApplicationAnswers[string] | undefined;
  fileLink?: string;
}) {
  const empty = (
    <p className="text-body text-muted-foreground">
      {notAsked ? "Not asked" : "Not answered"}
    </p>
  );

  if (Array.isArray(value)) {
    if (value.length === 0) return empty;
    return (
      <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
        {value.map((option) => (
          <li key={option}>{option}</li>
        ))}
      </ul>
    );
  }
  if (!value?.trim()) return empty;

  const scale = ratingScale(question);
  if (scale) {
    const chosen = scale.findIndex((step) => step.option === value);
    if (chosen !== -1) return <RatingScale scale={scale} chosen={chosen} />;
  }

  if (question.response_type === "file_upload") {
    const name = applicationFileName(value);
    return fileLink ? (
      <a
        href={fileLink}
        className="w-fit text-body text-info-foreground underline underline-offset-4 hover:text-primary focus-visible:focus-ring"
      >
        {name}
      </a>
    ) : (
      <p className="text-body">{name}</p>
    );
  }
  return <p className="text-body whitespace-pre-wrap break-words">{value}</p>;
}

interface ScaleStep {
  option: string;
  /** The option's leading number: "1" for "1 (Little to no experience)". */
  label: string;
}

/**
 * A single-choice question whose every option starts with a number ("1 (Little
 * to no experience)", "2", … "5+") is a rating scale. A bare "2" says nothing
 * without the scale around it.
 */
function ratingScale(question: ApplicationQuestion): ScaleStep[] | null {
  if (question.response_type !== "multiple_choice" && question.response_type !== "dropdown") {
    return null;
  }
  const options = question.response_options ?? [];
  if (options.length < 2 || options.length > 10) return null;
  const steps = options.map((option) => ({
    option,
    label: /^\s*(\d+\+?)(?:\s|$)/.exec(option)?.[1],
  }));
  return steps.every((step): step is ScaleStep => step.label !== undefined) ? steps : null;
}

function RatingScale({ scale, chosen }: { scale: ScaleStep[]; chosen: number }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="sr-only">
        {scale[chosen].label} out of {scale[scale.length - 1].label}
      </p>
      <div aria-hidden className="flex gap-1.5">
        {scale.map((step, index) => (
          <span
            key={step.option}
            className={
              index === chosen
                ? "flex size-8 items-center justify-center rounded-md bg-primary text-small font-medium text-primary-foreground"
                : "flex size-8 items-center justify-center rounded-md border border-border-subtle text-small text-muted-foreground"
            }
          >
            {step.label}
          </span>
        ))}
      </div>
      {scale[chosen].option !== scale[chosen].label ? (
        <p aria-hidden className="text-small text-muted-foreground">
          {scale[chosen].option}
        </p>
      ) : null}
    </div>
  );
}
