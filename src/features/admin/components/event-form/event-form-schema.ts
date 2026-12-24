import { DECISION_KINDS, DECISION_MESSAGE_LIMIT, EMPTY_DECISION_MESSAGES, isMessageTooLong, type DecisionMessages } from "@/lib/decision-messages";
import { eventContentProblem, type EventContent } from "../../lib/event-content";
import { dateLocationIssues, emptyAgendaDay, emptyLocation, type EventDateLocationDraft } from "../../lib/event-date-location";
import { parseEventDescription, type EventDescription } from "@/lib/event-description";
import { SHORT_OVERVIEW_MAX_LENGTH, shortOverviewTooLong } from "../../lib/event-overview";
import { eventSlugError, priceError, suggestedEventSlug, websiteUrlError } from "../../lib/event-configuration";
import {
  ResponseType,
  type CheckInSessionRow,
  type EventApplicationQuestionRow,
  type EventRow,
  type EventStatus,
  type EventType,
} from "@/lib/supabase/models";
import type { ApplicationQuestionTemplate } from "@/features/events/types";
import type {
  ApplicationQuestionInput,
  CheckInSessionDraft,
  CheckInSessionInput,
} from "@/features/admin/types";
import { APPLICATION_FILE_MAX_BYTES } from "@/lib/supabase-helpers/application-files";
import { windowLabels } from "../../lib/event-registration-window";
import { isReminderSchedule, type ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";
import {
  datetimeLocalToTimestamptz,
  timestamptzToDatetimeLocal,
  strictPacificTimestamp,
} from "@/lib/date";

export interface EventFormState {
  content: EventContent | null;
  date_location: EventDateLocationDraft | null;
  date_location_revision: number;
  configuration_initialized: boolean;
  marketing_mode: "disabled" | "hosted" | "external";
  marketing_url: string;
  page_slug: string;
  slug_edited: boolean;
  is_featured: boolean;
  pricing_mode: "legacy" | "free" | "paid";
  pricing_amount: string;
  name: string;
  short_description: string;
  description: string;
  description_rich: EventDescription | null;
  header_image_url: string;
  header_colour: string;
  event_colour: string;
  status: EventStatus;
  publish_at: string;
  event_type: EventType;
  regular_price: string;
  member_price: string;
  location_building: string;
  location_room: string;
  location_address_url: string;
  /** Pacific wall-clock `YYYY-MM-DDTHH:mm`, like every date field below. */
  starts_at: string;
  ends_at: string;
  max_capacity: string;
  /** Reminder emails to ticket holders before the event starts. */
  reminder_schedule: ReminderSchedule;
  image_url: string;
  registration_opens_at: string;
  registration_closes_at: string;
  created_at: string;
  mentors_enabled: boolean;
  sponsors_enabled: boolean;
  schedule_configuration_initialized: boolean;
  agenda_enabled: boolean;
  teams_configuration_initialized: boolean;
  teams_enabled: boolean;
  min_team_size: string;
  max_team_size: string;
  team_deadline: string;
  requires_application: boolean;
  decisions_release_at: string;
  confirmation_deadline: string;
  /** The messages execs add to the decision emails. */
  decision_messages: DecisionMessages;
}

export interface MentorDraft {
  id?: string;
  isEditing?: boolean;
  full_name: string;
  position: string;
  linkedin_url: string;
  description: string;
  profile_image_path: string;
}

export interface SponsorDraft {
  id?: string;
  isEditing?: boolean;
  name: string;
  brand_logo_path: string;
}

export const EMPTY_CHECK_IN_SESSION: CheckInSessionDraft = {
  name: "",
  start_time: "",
  end_time: "",
};

export const defaultFormState: EventFormState = {
  content: null,
  date_location: null,
  date_location_revision: 0,
  configuration_initialized: true,
  marketing_mode: "hosted",
  marketing_url: "",
  page_slug: "",
  slug_edited: false,
  is_featured: false,
  pricing_mode: "free",
  pricing_amount: "0",
  name: "",
  short_description: "",
  description: "",
  description_rich: null,
  header_image_url: "",
  header_colour: "#325DC4",
  event_colour: "#325DC4",
  status: "draft",
  publish_at: "",
  event_type: "regular",
  regular_price: "",
  member_price: "",
  location_building: "",
  location_room: "",
  location_address_url: "",
  starts_at: "",
  ends_at: "",
  max_capacity: "",
  // Off for anything saved before reminders existed; a new event starts at a
  // day before (getInitialFormState).
  reminder_schedule: "off",
  image_url: "",
  registration_opens_at: "",
  registration_closes_at: "",
  created_at: "",
  mentors_enabled: false,
  sponsors_enabled: false,
  schedule_configuration_initialized: true,
  agenda_enabled: false,
  teams_configuration_initialized: true,
  teams_enabled: false,
  min_team_size: "",
  max_team_size: "",
  team_deadline: "",
  requires_application: false,
  decisions_release_at: "",
  confirmation_deadline: "",
  decision_messages: EMPTY_DECISION_MESSAGES,
};

export function getInitialFormState(): EventFormState {
  return {
    ...defaultFormState,
    reminder_schedule: "1d",
    date_location: { version: 2, automatic: true, audience: "everyone", location: emptyLocation(), dates: [emptyAgendaDay()] },
  };
}

/** The builder's form state for a stored event. */
export function formStateFromEvent(event: EventRow): EventFormState {
  return {
    content: null,
    date_location: null,
    date_location_revision: 0,
    configuration_initialized: true,
    marketing_mode: (event.configured_marketing_mode ?? (event.marketing_url ? "external" : "hosted")) as EventFormState["marketing_mode"],
    marketing_url: event.configured_marketing_url ?? event.marketing_url ?? "",
    page_slug: event.configured_slug ?? event.slug ?? "",
    slug_edited: event.configured_slug_edited ?? true,
    is_featured: event.is_featured,
    pricing_mode: (event.configured_pricing_mode ?? "legacy") as EventFormState["pricing_mode"],
    pricing_amount: String(event.configured_price ?? event.regular_price ?? ""),
    name: event.name ?? "",
    short_description: event.short_description ?? "",
    description: event.description ?? "",
    description_rich: parseEventDescription(event.description_rich),
    header_image_url: event.header_image_url ?? "",
    header_colour: event.header_colour ?? (event.header_image_url ? "" : "#325DC4"),
    event_colour: event.event_colour ?? "#325DC4",
    status: event.status,
    publish_at: timestamptzToDatetimeLocal(event.publish_at),
    event_type: event.event_type,
    regular_price: String(event.regular_price ?? ""),
    member_price: String(event.member_price ?? ""),
    location_building: event.location_building ?? "",
    location_room: event.location_room ?? "",
    location_address_url: event.location_address_url ?? "",
    starts_at: timestamptzToDatetimeLocal(event.starts_at),
    ends_at: timestamptzToDatetimeLocal(event.ends_at),
    max_capacity: String(event.max_capacity ?? ""),
    reminder_schedule: isReminderSchedule(event.reminder_schedule) ? event.reminder_schedule : "off",
    image_url: event.image_url ?? "",
    registration_opens_at: timestamptzToDatetimeLocal(
      event.registration_opens_at
    ),
    registration_closes_at: timestamptzToDatetimeLocal(
      event.registration_closes_at
    ),
    created_at: event.created_at ?? "",
    mentors_enabled: event.mentors_enabled,
    sponsors_enabled: event.sponsors_enabled,
    schedule_configuration_initialized: true,
    agenda_enabled: event.agenda_enabled ?? true,
    teams_configuration_initialized: true,
    teams_enabled: event.teams_enabled ?? false,
    min_team_size: String(event.min_team_size ?? ""),
    max_team_size: String(event.max_team_size ?? ""),
    team_deadline: timestamptzToDatetimeLocal(event.team_deadline),
    requires_application: event.requires_application,
    decisions_release_at: "",
    confirmation_deadline: "",
    decision_messages: EMPTY_DECISION_MESSAGES,
  };
}

/** The builder's application question drafts for stored questions. */
export function questionsFromRows(
  questions: EventApplicationQuestionRow[]
): ApplicationQuestionTemplate[] {
  return questions.map((question) => ({
    id: question.id,
    question: question.question ?? "",
    description: question.description ?? "",
    response: question.response_type,
    is_required: question.is_required,
    max_char_limit: question.max_char_limit ?? "",
    response_options: question.response_options ?? [],
    retired_at: question.retired_at,
    content_edited_at: question.content_edited_at,
    restrict_file_types: question.restrict_file_types,
    allowed_file_types: question.allowed_file_types,
    max_file_size_bytes: question.max_file_size_bytes,
  }));
}

/** The builder's check-in session drafts for stored sessions. */
export function checkInDraftsFromRows(
  sessions: (Pick<CheckInSessionRow, "name" | "start_time" | "end_time"> & { id?: string })[]
): CheckInSessionDraft[] {
  return sessions.map((session) => ({
    id: session.id,
    name: session.name ?? "",
    start_time: timestamptzToDatetimeLocal(session.start_time),
    end_time: timestamptzToDatetimeLocal(session.end_time),
  }));
}

export function isDateTimeRangeInvalid(start: string, end: string) {
  return Boolean(start && end && new Date(start) >= new Date(end));
}

/** Whether a date field holds both its date and its time. */
export function isCompleteDateTime(value: string) {
  return datetimeLocalToTimestamptz(value) !== null;
}

export function isEventScheduleRangeInvalid(formState: EventFormState) {
  const { starts_at, ends_at } = formState;
  if (!isCompleteDateTime(starts_at) || !isCompleteDateTime(ends_at))
    return false;
  return isDateTimeRangeInvalid(starts_at, ends_at);
}

export function createFormSnapshot(
  formState: EventFormState,
  checkInEvents: CheckInSessionDraft[],
  mentors: MentorDraft[],
  sponsors: SponsorDraft[],
  applicationTemplate: ApplicationQuestionTemplate[],
  pendingImageFile: File | null = null,
  pendingHeaderFile: File | null = null
) {
  return JSON.stringify({
    formState,
    checkInEvents,
    mentors,
    sponsors,
    applicationTemplate,
    pendingHeaderFile: pendingHeaderFile ? { name: pendingHeaderFile.name, size: pendingHeaderFile.size, lastModified: pendingHeaderFile.lastModified } : null,
    pendingImageFile: pendingImageFile
      ? {
          name: pendingImageFile.name,
          size: pendingImageFile.size,
          lastModified: pendingImageFile.lastModified,
        }
      : null,
  });
}

export type BuilderSection = "basics" | "description" | "agenda" | "registration" | "applications" | "teams" | "people" | "resources" | "publish";
export interface EventFormIssue {
  section: BuilderSection;
  target: string;
  message: string;
  /** Missing required values stay quiet until Publish. */
  required: boolean;
}

/** One validation result drives publication, the Publish footer, counts and field feedback. */
export function validateEventForm(
  formState: EventFormState,
  checkInEvents: CheckInSessionDraft[],
  applicationTemplate: ApplicationQuestionTemplate[],
  mentors: MentorDraft[] = [],
  sponsors: SponsorDraft[] = []
) {
  const issues: EventFormIssue[] = [];
  const add = (section: BuilderSection, target: string, message: string | null, required = false) => {
    if (message) issues.push({ section, target, message, required });
  };
  if (!formState.name.trim()) add("basics", "event-name", "Event name is required.", true);
  if (!formState.short_description.trim()) add("description", "short-overview", "Short description is required.", true);
  if (shortOverviewTooLong(formState.short_description)) add("description", "short-overview", `Short overview must be ${SHORT_OVERVIEW_MAX_LENGTH} characters or fewer.`);
  if (formState.description.length > 3000) add("description", "long-overview", "Long overview must be 3,000 characters or fewer.");
  if (formState.marketing_mode !== "disabled" && !formState.description.trim()) add("description", "long-overview", "Description is required.", true);
  if (formState.marketing_mode === "external") add("basics", "event-website", websiteUrlError(formState.marketing_url), !formState.marketing_url);
  if (formState.marketing_mode === "hosted") add("basics", "event-page-slug", eventSlugError(formState.page_slug || (!formState.slug_edited ? suggestedEventSlug(formState.name) : "")), !formState.page_slug && (formState.slug_edited || !formState.name.trim()));
  if (formState.pricing_mode !== "legacy") add("basics", "configured-price", priceError(formState.pricing_mode === "free" ? "0" : formState.pricing_amount), !formState.pricing_amount);
  if (!formState.max_capacity || !/^\d+$/.test(formState.max_capacity) || !Number.isSafeInteger(Number(formState.max_capacity)) || Number(formState.max_capacity) > 2147483647) add("registration", "event-capacity", "Capacity must be a nonnegative whole number.", !formState.max_capacity);
  const invalidSections = {
    mentors: mentors.some(mentor => !mentor.full_name.trim()),
    sponsors: sponsors.some(sponsor => !sponsor.name.trim()),
    applications: false,
  };
  if (invalidSections.mentors) add("people", "builder-people", "Every mentor requires a full name.", true);
  if (invalidSections.sponsors) add("people", "builder-people", "Every sponsor requires a name.", true);
  if (formState.publish_at) {
    if (formState.status !== "draft") add("publish", "publish-date", "Only draft events can have a publish date.");
    else if (!strictPacificTimestamp(formState.publish_at)) add("publish", "publish-date", "Publish date must be a valid date and time in Pacific time.");
    else if (Date.parse(strictPacificTimestamp(formState.publish_at)!) <= Date.now()) add("publish", "publish-date", "Publish date must be in the future.");
    else if (formState.registration_closes_at && strictPacificTimestamp(formState.registration_closes_at) && strictPacificTimestamp(formState.publish_at)! >= strictPacificTimestamp(formState.registration_closes_at)!) add("publish", "publish-date", `Publish time must be before ${formState.requires_application ? "applications close" : "registration closes"}.`);
  }
  if (formState.date_location) {
    issues.push(...dateLocationIssues(formState.date_location).map(issue => ({ ...issue, section: "agenda" as const })));
  } else {
    if (!isCompleteDateTime(formState.starts_at) || !isCompleteDateTime(formState.ends_at)) add("agenda", "builder-agenda", "Event start and end dates and times are required.", true);
    else if (isEventScheduleRangeInvalid(formState)) add("agenda", "builder-agenda", "Event end time must be after the start time.");
    if (!checkInEvents.every(item => item.name && item.start_time && item.end_time)) add("registration", "builder-registration", "All check-in sessions require name, start time, and end time.", true);
    else if (checkInEvents.some(item => isDateTimeRangeInvalid(item.start_time, item.end_time))) add("registration", "builder-registration", "Check-in end time must be after the start time.");
  }
  // The window sits under Applications on an event that takes them.
  const windowSection = formState.requires_application ? "applications" : "registration";
  const window = windowLabels(formState.requires_application);
  for (const field of ["registration_opens_at", "registration_closes_at"] as const) {
    if (formState[field] && !strictPacificTimestamp(formState[field])) add(windowSection, `${field}-date`, window.incomplete);
  }
  if (isDateTimeRangeInvalid(formState.registration_opens_at, formState.registration_closes_at)) add(windowSection, "registration_closes_at-date", window.reversed);
  const questionErrors: Record<number, string> = {};
  if (formState.requires_application && !applicationTemplate.length) questionErrors[-1] = "Applications require at least one valid question before publication.";
  applicationTemplate.forEach((item, index) => {
    if (!item.question.trim()) {
      questionErrors[index] = "Question is required.";
    } else if (
      (item.response === ResponseType.short_text ||
        item.response === ResponseType.long_text) &&
      item.max_char_limit !== "" &&
      (!Number.isSafeInteger(item.max_char_limit) || item.max_char_limit <= 0)
    ) {
      questionErrors[index] =
        "Text response questions require a maximum character limit greater than 0.";
    } else if (
      (item.response === ResponseType.checkbox ||
        item.response === ResponseType.multiple_choice ||
        item.response === ResponseType.dropdown) &&
      (!item.response_options?.length ||
        !item.response_options.every((option) => option.trim()))
    ) {
      questionErrors[index] =
        "Select response questions require at least one option.";
    }
  });

  invalidSections.applications = Object.keys(questionErrors).length > 0;
  for (const [index, message] of Object.entries(questionErrors)) add("applications", Number(index) < 0 ? "builder-applications" : `question_${index}`, message, true);
  add("teams", "builder-teams", teamSettingsProblem(formState));
  add("applications", "builder-applications", applicationTimingProblem(formState));
  for (const kind of DECISION_KINDS) {
    if (isMessageTooLong(formState.decision_messages[kind])) add("applications", `decision-message-${kind}`, `The ${kind} email’s message must be ${DECISION_MESSAGE_LIMIT.toLocaleString("en-CA")} characters or fewer.`);
  }
  if (formState.content) {
    const content = formState.content;
    for (const section of content.sections) {
      const problem = eventContentProblem({ ...content, sections: [section], links: [] });
      add("people", `people-section-${section.key}`, problem, !!problem && (!section.title.trim() || !section.items.length || section.items.some(item => !item.name.trim())));
    }
    // Cross-section constraints are checked once as well.
    const problem = eventContentProblem({ ...content, links: [] });
    if (problem && !issues.some(issue => issue.section === "people" && issue.message === problem)) add("people", "builder-people", problem);
    for (const link of content.links) add("resources", `url-${link.id}`, eventContentProblem({ ...content, sections: [], links: [link] }), !link.url || (link.type === "other" && !link.label.trim()));
  }
  // Keep the public result's existing question error message for callers.
  const first = issues[0];
  const error = first && first.section === "applications" && first.target.startsWith("question_") ? "Please fix the errors in application questions." : first?.message ?? null;
  return { error, issues, questionErrors, invalidSections };
}

const isTextType = (response: ApplicationQuestionTemplate["response"]) =>
  response === ResponseType.short_text || response === ResponseType.long_text;

const isChoiceType = (response: ApplicationQuestionTemplate["response"]) =>
  response === ResponseType.checkbox ||
  response === ResponseType.multiple_choice ||
  response === ResponseType.dropdown;

/**
 * The builder's questions as the save sends them, in order. A saved question
 * keeps its id so the save updates it, and with it the answers to it, in
 * place; a new one has a null id. File questions carry the upload bucket's
 * fixed rule (one PDF, at most 5 MB), which the save applies regardless.
 */
export function toApplicationQuestionInputs(
  applicationTemplate: ApplicationQuestionTemplate[],
  { applicationsOpen = false }: { applicationsOpen?: boolean } = {}
): ApplicationQuestionInput[] {
  return applicationTemplate.map((question, sortOrder) => {
    const isFile = question.response === ResponseType.file_upload;
    // Once applications are open, a saved file question keeps the file
    // settings it has (the save refuses to narrow them) and a question can be
    // retired. Before that, a file question is always one PDF of at most 5 MB.
    if (applicationsOpen) {
      const stored = Boolean(question.id) && question.restrict_file_types !== undefined;
      return {
        id: question.id ?? null,
        question: question.question,
        description: question.description || null,
        response_type: question.response,
        is_required: question.is_required,
        sort_order: sortOrder,
        max_char_limit: isTextType(question.response)
          ? question.max_char_limit === ""
            ? null
            : question.max_char_limit
          : null,
        response_options: isChoiceType(question.response)
          ? question.response_options || []
          : null,
        restrict_file_types: stored ? question.restrict_file_types : isFile,
        allowed_file_types: stored ? question.allowed_file_types : isFile ? ["pdf"] : null,
        max_file_size_bytes: stored ? question.max_file_size_bytes : isFile ? APPLICATION_FILE_MAX_BYTES : null,
        retired_at: question.retired_at ?? null,
      };
    }
    return {
      id: question.id ?? null,
      question: question.question,
      description: question.description || null,
      response_type: question.response,
      is_required: question.is_required,
      sort_order: sortOrder,
      max_char_limit: isTextType(question.response)
        ? question.max_char_limit === ""
          ? null
          : question.max_char_limit
        : null,
      response_options: isChoiceType(question.response)
        ? question.response_options || []
        : null,
      restrict_file_types: isFile,
      allowed_file_types: isFile ? ["pdf"] : null,
      max_file_size_bytes: isFile ? APPLICATION_FILE_MAX_BYTES : null,
    };
  });
}

/**
 * The builder's questions after a save, each with the id the save gave it
 * (`questionIds` is in the order the questions were sent), so the next save
 * updates them rather than adding them again.
 */
export function withSavedQuestionIds(
  applicationTemplate: ApplicationQuestionTemplate[],
  questionIds: string[]
): ApplicationQuestionTemplate[] {
  return applicationTemplate.map((question, index) => ({
    ...question,
    id: questionIds[index] ?? question.id,
  }));
}

/**
 * The builder's check-in sessions as the save sends them, in order. A saved
 * session keeps its id so the save updates it, and keeps the check-ins to it;
 * a new one has a null id. Only call this on a validated form: every time is
 * complete.
 */
export function toCheckInSessionInputs(
  checkInEvents: CheckInSessionDraft[]
): CheckInSessionInput[] {
  return checkInEvents.map((session) => ({
    id: session.id ?? null,
    name: session.name,
    start_time: datetimeLocalToTimestamptz(session.start_time)!,
    end_time: datetimeLocalToTimestamptz(session.end_time)!,
  }));
}

/**
 * The builder's check-in sessions after a save, each with the id the save gave
 * it (`sessionIds` is in the order the sessions were sent), so the next save
 * updates them rather than adding them again.
 */
export function withSavedCheckInSessionIds(
  checkInEvents: CheckInSessionDraft[],
  sessionIds: string[]
): CheckInSessionDraft[] {
  return checkInEvents.map((session, index) => ({
    ...session,
    id: sessionIds[index] ?? session.id,
  }));
}

/** Validate complete Pacific moments without making historical edits expire. */
export function applicationTimingProblem(state: Pick<EventFormState, "decisions_release_at" | "confirmation_deadline">) {
  const release = state.decisions_release_at;
  const confirm = state.confirmation_deadline;
  if ([release, confirm].some(value => value && !strictPacificTimestamp(value))) return "Application timing requires a valid, unambiguous Pacific date and time.";
  if (release && confirm && strictPacificTimestamp(confirm)! <= strictPacificTimestamp(release)!) return "Confirm by must be later than Release decisions on.";
  return null;
}

/** Retained settings are validated even when hidden; working drafts may be incomplete. */
export function teamSettingsProblem(state: Pick<EventFormState, "min_team_size" | "max_team_size" | "team_deadline">) {
  for (const [label, value] of [["Minimum", state.min_team_size], ["Maximum", state.max_team_size]]) {
    if (value !== "" && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > 2147483647)) return `${label} team size must be a positive whole number no greater than 2,147,483,647.`;
  }
  if (state.min_team_size && state.max_team_size && Number(state.min_team_size) > Number(state.max_team_size)) return "Minimum team size cannot exceed maximum team size.";
  if (state.team_deadline && !strictPacificTimestamp(state.team_deadline)) return "Team deadline requires a valid, unambiguous Pacific date and time.";
  return null;
}
