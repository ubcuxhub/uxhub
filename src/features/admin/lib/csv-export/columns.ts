import { REVIEW_STATE_BADGES } from "@/features/admin/components/ReviewStateBadge";
import { eventStatusLabel } from "@/features/admin/components/EventStatusBadge";
import {
  REGISTRATION_LABELS,
  getRegistrationStatus,
  type AdminEventTableRow,
} from "@/features/admin/lib/admin-event-table";
import {
  STUDENT_STATUS_LABELS,
  membershipLabel,
  type ApplicationReviewState,
} from "@/features/admin/lib/application-review";
import { formatMembershipTypeName } from "@/features/memberships/lib/display";
import { applicationFileName, decodeCheckboxResponse } from "@/lib/application-response";
import { YEAR_LABELS } from "@/lib/constants";
import type { CsvColumn } from "@/lib/csv";
import { pacificDate, timestamptzToDatetimeLocal } from "@/lib/date";
import type { ApplicantExportRecord } from "@/lib/supabase-helpers/applicant-export";
import type { AttendeeExportRecord, TeamExportRecord } from "@/lib/supabase-helpers/roster-export";
import type { UserExportRecord } from "@/lib/supabase-helpers/user-export";
import type { EventApplicationQuestionRow } from "@/lib/supabase/models";

/** "2026-11-20 19:00" in Pacific Time, which spreadsheets read as a date and sort. */
const pacificDateTime = (value: string | null) => timestamptzToDatetimeLocal(value).replace("T", " ");

export const USER_COLUMNS: readonly CsvColumn<UserExportRecord>[] = [
  { header: "Name", value: (user) => user.name },
  { header: "Email", value: (user) => user.email },
  { header: "Role", value: (user) => user.role },
  { header: "Membership type", value: (user) => user.membershipType && formatMembershipTypeName(user.membershipType) },
  { header: "Membership expiry", value: (user) => pacificDate(user.membershipExpiry) },
  { header: "Faculty", value: (user) => user.faculty },
  { header: "Major", value: (user) => user.major },
  { header: "School", value: (user) => user.school },
  { header: "Study year", value: (user) => user.studyYear },
  { header: "Account creation date", value: (user) => pacificDate(user.createdAt) },
];

export const EVENT_COLUMNS: readonly CsvColumn<AdminEventTableRow>[] = [
  { header: "Name", value: ({ event }) => event.name },
  { header: "Start", value: ({ event }) => pacificDateTime(event.starts_at) },
  { header: "End", value: ({ event }) => pacificDateTime(event.ends_at) },
  { header: "Status", value: ({ event }) => eventStatusLabel(event.status, event.publish_at) },
  { header: "Registration", value: (row) => REGISTRATION_LABELS[getRegistrationStatus(row)] },
  { header: "Registered", value: (row) => row.registrationCount },
  { header: "Capacity", value: ({ event }) => event.max_capacity },
  {
    header: "Applications to review",
    // Blank, not 0, for an event that takes no applications.
    value: ({ event, applicationsToReview }) => (event.requires_application ? applicationsToReview : null),
  },
];

export const TEAM_MEMBER_COLUMNS: readonly CsvColumn<TeamExportRecord>[] = [
  { header: "Team", value: (member) => member.team },
  { header: "Name", value: (member) => member.name },
  { header: "Email", value: (member) => member.email },
];

export const ATTENDEE_COLUMNS: readonly CsvColumn<AttendeeExportRecord>[] = [
  { header: "Name", value: (attendee) => attendee.name },
  { header: "Email", value: (attendee) => attendee.email },
  { header: "Checked in at", value: (attendee) => pacificDateTime(attendee.checkedInAt) },
];

type ApplicantRow = ApplicantExportRecord & { state: ApplicationReviewState };
type Question = Pick<
  EventApplicationQuestionRow,
  "id" | "question" | "response_type" | "response_options" | "retired_at"
>;

const APPLICANT_COLUMNS: readonly CsvColumn<ApplicantRow>[] = [
  { header: "Name", value: (applicant) => applicant.name },
  { header: "Email", value: (applicant) => applicant.email },
  { header: "Program", value: (applicant) => applicant.program },
  { header: "Year", value: (applicant) => applicant.year && YEAR_LABELS[applicant.year] },
  {
    header: "Student status",
    value: (applicant) => applicant.studentStatus && STUDENT_STATUS_LABELS[applicant.studentStatus],
  },
  { header: "Membership", value: (applicant) => membershipLabel(applicant.membership) },
  { header: "Applied date", value: (applicant) => pacificDate(applicant.appliedAt) },
  { header: "Status", value: (applicant) => REVIEW_STATE_BADGES[applicant.state].label },
  { header: "Offer deadline", value: (applicant) => pacificDateTime(applicant.offerExpiresAt) },
];

/** A stored answer as a reader sees it: options apart by "; ", since one may hold a comma. */
function answerText(question: Question, response: string | undefined): string {
  if (question.response_type === "checkbox") {
    return decodeCheckboxResponse(response, question.response_options).join("; ");
  }
  if (question.response_type === "file_upload") return applicationFileName(response);
  return response ?? "";
}

/**
 * The applicant's details, then a column per question in form order. A retired
 * question gets one only while someone in the file answered it.
 */
export function applicantColumns(
  questions: readonly Question[],
  applicants: readonly ApplicantRow[],
): CsvColumn<ApplicantRow>[] {
  return [
    ...APPLICANT_COLUMNS,
    ...questions
      .filter(
        (question) =>
          !question.retired_at ||
          applicants.some((applicant) => answerText(question, applicant.responses.get(question.id)).trim()),
      )
      .map((question) => ({
        header: question.question,
        value: (applicant: ApplicantRow) => answerText(question, applicant.responses.get(question.id)),
      })),
  ];
}
