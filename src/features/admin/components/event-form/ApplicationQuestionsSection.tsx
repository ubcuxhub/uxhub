"use client";

import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  ArrowDown,
  LockKeyhole,
  CheckSquare,
  ChevronDown,
  CircleDot,
  FileUp,
  ListMinus,
  Text,
  Plus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IconButton } from "@/components/ui/icon-button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import {
  ResponseType,
  type ApplicationQuestionTemplate,
} from "@/features/events/types";
import { APPLICATION_FILE_MAX_BYTES } from "@/lib/supabase-helpers/application-files";
import {
  APPLICATIONS_OPEN_NOTICE,
  NEWLY_REQUIRED_REASON,
  NO_NEW_LIMIT_REASON,
  OPTIONS_LOCKED_REASON,
  RAISE_LIMIT_REASON,
  TYPE_LOCKED_REASON,
  characterLimitIssue,
  lockedOptionCount,
  savedQuestion,
} from "../../lib/application-question-rules";

interface ApplicationQuestionsSectionProps {
  registrationModeOwned?: boolean;
  /** Applications are open: the first one has been submitted. */
  locked?: boolean;
  /** The questions as saved, which decide what each may change to once open. */
  savedQuestions?: ApplicationQuestionTemplate[];
  onMove: (index: number, direction: -1 | 1) => void;
  enabled: boolean;
  applicationTemplate: ApplicationQuestionTemplate[];
  questionErrors: Record<number, string>;
  onEnabledChange: (enabled: boolean) => void;
  onAdd: (type: ResponseType) => void;
  onRemove: (index: number) => void;
  onUpdate: (
    index: number,
    field: keyof ApplicationQuestionTemplate,
    value: string | ResponseType | number | boolean | string[] | null
  ) => void;
  onAddResponseOption: (index: number) => void;
  onUpdateResponseOption: (
    questionIndex: number,
    optionIndex: number,
    value: string
  ) => void;
  onRemoveResponseOption: (questionIndex: number, optionIndex: number) => void;
}

const questionTypes = [
  { value: ResponseType.short_text, label: "Short form", icon: ListMinus },
  { value: ResponseType.long_text, label: "Long form", icon: Text },
  { value: ResponseType.checkbox, label: "Checkboxes", icon: CheckSquare },
  {
    value: ResponseType.multiple_choice,
    label: "Multiple choice",
    icon: CircleDot,
  },
  { value: ResponseType.file_upload, label: "File upload", icon: FileUp },
  { value: ResponseType.dropdown, label: "Dropdown", icon: ChevronDown },
] as const;

const choiceTypes = new Set<ResponseType>([
  ResponseType.checkbox,
  ResponseType.multiple_choice,
  ResponseType.dropdown,
]);

export function ApplicationQuestionsSection({
  registrationModeOwned = false,
  locked = false,
  savedQuestions = [],
  onMove,
  enabled,
  applicationTemplate,
  questionErrors,
  onEnabledChange,
  onAdd,
  onRemove,
  onUpdate,
  onAddResponseOption,
  onUpdateResponseOption,
  onRemoveResponseOption,
}: ApplicationQuestionsSectionProps) {
  if (registrationModeOwned && !enabled) return null;
  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-5"><CardTitle>Application questions</CardTitle><CardDescription>Choose the questions applicants answer. Applications need at least one valid question before publication.</CardDescription></CardHeader>
      <CardContent className="px-5"><FieldSet className="gap-5">
      <div className="flex items-center justify-between gap-4">
        <FieldLegend className="sr-only">Application questions</FieldLegend>
        {!registrationModeOwned && <div className="flex items-center gap-2">
          <Switch
            id="requires_application"
            disabled={locked}
            checked={enabled}
            onCheckedChange={onEnabledChange}
          />
          <FieldLabel htmlFor="requires_application">Enabled</FieldLabel>
        </div>}
      </div>

      {enabled && (
        <FieldGroup className="gap-5">
          {locked && <p className="flex items-start gap-2 rounded-lg bg-muted p-4 text-small"><LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />{APPLICATIONS_OPEN_NOTICE}</p>}
          {questionErrors[-1] && <FieldError>{questionErrors[-1]}</FieldError>}
          {applicationTemplate.map((question, index) => {
            const type = questionTypes.find(
              (option) => option.value === question.response
            );
            const questionError = questionErrors[index];
            const labelError = questionError === "Question is required." ? questionError : undefined;
            const saved = locked ? savedQuestion(savedQuestions, question) : undefined;
            const retired = locked && Boolean(question.retired_at);
            const limitIssue = characterLimitIssue(question, saved);
            const answerError = labelError ? undefined : questionError ?? limitIssue ?? undefined;
            const fixedOptions = lockedOptionCount(saved);
            return (
              <Card key={question.id ?? `application-${index}`} className="gap-4 py-5">
                <CardHeader className="flex flex-wrap items-center justify-between gap-2 px-5">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-body-medium">Question {index + 1} · {type?.label}{retired && <Badge variant="neutral">Retired</Badge>}</CardTitle>
                  <div className="flex gap-1">
                    {!retired && <>
                      <IconButton className="max-sm:min-h-11 max-sm:min-w-11" label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUp aria-hidden /></IconButton>
                      <IconButton className="max-sm:min-h-11 max-sm:min-w-11" label={`Move question ${index + 1} down`} disabled={index === applicationTemplate.length - 1} onClick={() => onMove(index, 1)}><ArrowDown aria-hidden /></IconButton>
                    </>}
                    {saved ? (retired
                      ? <Button type="button" variant="outline" size="sm" className="max-sm:min-h-11" aria-label={`Restore question ${index + 1}`} onClick={() => onUpdate(index, "retired_at", null)}><ArchiveRestore data-icon="inline-start" aria-hidden />Restore</Button>
                      : <Button type="button" variant="ghost" size="sm" className="max-sm:min-h-11" aria-label={`Retire question ${index + 1}`} onClick={() => onUpdate(index, "retired_at", new Date().toISOString())}><Archive data-icon="inline-start" aria-hidden />Retire</Button>)
                      : <IconButton className="max-sm:min-h-11 max-sm:min-w-11" variant="ghost" label={`Remove question ${index + 1}`} onClick={() => onRemove(index)}><X aria-hidden /></IconButton>}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 px-5">
                {retired ? <div className="space-y-2">
                  <p className="break-words font-medium">{question.question}</p>
                  <FieldDescription>Hidden from applicants. It stays in review beside the answers it already has. Restore it to ask it again.</FieldDescription>
                </div> : <>
                {saved && <FieldDescription>{TYPE_LOCKED_REASON}</FieldDescription>}
                <div className="flex items-center gap-2">
                  <FieldLabel htmlFor={`question_required_${index}`}>
                    Required
                  </FieldLabel>
                  <Checkbox
                    id={`question_required_${index}`}
                    checked={question.is_required}
                    onCheckedChange={(checked) =>
                      onUpdate(index, "is_required", checked)
                    }
                  />
                </div>
                {saved && question.is_required && !saved.is_required && <FieldDescription>{NEWLY_REQUIRED_REASON}</FieldDescription>}
                <Field data-invalid={labelError ? true : undefined}>
                  <FieldLabel htmlFor={`question_${index}`}>Question</FieldLabel>
                  <Input
                    id={`question_${index}`}
                    value={question.question}
                    onChange={(event) =>
                      onUpdate(index, "question", event.target.value)
                    }
                    aria-describedby={labelError ? `question_${index}_error` : undefined}
                    aria-invalid={labelError ? true : undefined}
                    required
                  />
                  <FieldError id={`question_${index}_error`}>{labelError}</FieldError>
                </Field>
                {(question.response === ResponseType.short_text ||
                  question.response === ResponseType.long_text) && (
                  <Field className="max-w-xs" data-invalid={!!answerError}>
                    <FieldLabel htmlFor={`max_char_limit_${index}`}>
                      Maximum characters (optional)
                    </FieldLabel>
                    <Input
                      id={`max_char_limit_${index}`}
                      type="number"
                      min={saved && saved.max_char_limit !== "" ? saved.max_char_limit : 1}
                      step="1"
                      disabled={saved?.max_char_limit === ""}
                      aria-invalid={!!answerError}
                      aria-describedby={answerError ? `answer_${index}_error` : undefined}
                      value={question.max_char_limit}
                      placeholder={
                        question.response === ResponseType.short_text
                          ? "255"
                          : "5000"
                      }
                      onChange={(event) =>
                        onUpdate(
                          index,
                          "max_char_limit",
                          event.target.value === ""
                            ? ""
                            : Number(event.target.value)
                        )
                      }
                    />
                    {saved && <FieldDescription>{saved.max_char_limit === "" ? NO_NEW_LIMIT_REASON : RAISE_LIMIT_REASON}</FieldDescription>}
                    <FieldError id={`answer_${index}_error`}>{answerError}</FieldError>
                  </Field>
                )}

                {choiceTypes.has(question.response) && (
                  <FieldSet className="gap-3">
                    <FieldLegend variant="label">Options</FieldLegend>
                    <FieldGroup className="gap-2">
                      {question.response_options.map((option, optionIndex) => (
                        <div
                          key={`option-${index}-${optionIndex}`}
                          className="flex items-center gap-2"
                        >
                          <span className="w-5 text-small text-muted-foreground">
                            {question.response === ResponseType.dropdown
                              ? `${optionIndex + 1}.`
                              : question.response ===
                                  ResponseType.multiple_choice
                                ? "○"
                                : "□"}
                          </span>
                          <Input
                            value={option}
                            aria-label={`Question ${index + 1}, option ${optionIndex + 1}`}
                            aria-invalid={!!answerError}
                            aria-describedby={answerError ? `answer_${index}_error` : undefined}
                            disabled={optionIndex < fixedOptions}
                            onChange={(event) =>
                              onUpdateResponseOption(
                                index,
                                optionIndex,
                                event.target.value
                              )
                            }
                            required
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="max-sm:min-h-11 max-sm:min-w-11"
                            aria-label={`Remove option ${optionIndex + 1}`}
                            disabled={optionIndex < fixedOptions}
                            onClick={() =>
                              onRemoveResponseOption(index, optionIndex)
                            }
                          >
                            <X />
                          </Button>
                        </div>
                      ))}
                    </FieldGroup>
                    {fixedOptions > 0 && <FieldDescription>{OPTIONS_LOCKED_REASON}</FieldDescription>}
                    <FieldError id={`answer_${index}_error`}>{answerError}</FieldError>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-fit"
                      onClick={() => onAddResponseOption(index)}
                    >
                      <Plus data-icon="inline-start" />
                      Add Option
                    </Button>
                  </FieldSet>
                )}

                </>}
                {!retired && question.response === ResponseType.file_upload && (
                  <FieldDescription>
                    Applicants upload one PDF, up to{" "}
                    {APPLICATION_FILE_MAX_BYTES / (1024 * 1024)} MB.
                  </FieldDescription>
                )}
                </CardContent>
              </Card>
            );
          })}

          <Card className="bg-section py-5"><CardContent className="space-y-3 px-5"><p className="text-body-medium">Add a question</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {questionTypes.map(({ value, label, icon: Icon }) => (
                <Button
                  key={value}
                  type="button"
                  variant="outline"
                  className="min-h-11 justify-start sm:min-h-10"
                  onClick={() => onAdd(value)}
                >
                  <Icon data-icon="inline-start" />
                  {label}
                </Button>
              ))}
            </div>
          </CardContent></Card>
        </FieldGroup>
      )}
    </FieldSet></CardContent></Card>
  );
}
