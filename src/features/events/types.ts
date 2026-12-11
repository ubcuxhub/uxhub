import {
  ResponseType,
  type EventRow,
  type ResponseType as ResponseTypeValue,
} from "@/lib/supabase/models";

export { ResponseType };

/**
 * An application question in the admin builder. `id` is the saved question's,
 * absent until the first save; saving sends it back so the question, and the
 * answers to it, keep that id.
 */
export interface ApplicationQuestionTemplate {
  /** Stable editor identity while a server-assigned id is pending. */
  clientKey?: string;
  id?: string;
  question: string;
  description: string;
  response: ResponseTypeValue;
  is_required: boolean;
  max_char_limit: number | "";
  response_options: string[];
  /**
   * When the question was retired: hidden from applicants, still shown in
   * review. Set to a time to retire it; the save stamps the real time.
   */
  retired_at?: string | null;
  /** When its wording last changed after applications opened (read-only). */
  content_edited_at?: string | null;
  /**
   * The stored file settings, which the builder doesn't edit but sends back
   * once applications are open so that a save can't narrow them.
   */
  restrict_file_types?: boolean;
  allowed_file_types?: string[] | null;
  max_file_size_bytes?: number | null;
}

/**
 * The badge on a student's event card and event page, naming their event
 * state (docs/event-states.md). `date` completes "Opens" and "Register by".
 * Build one with `eventBadgeFor`.
 */
export interface EventBadge {
  status:
    | "opens"
    | "registration_open"
    | "full"
    | "registration_closed"
    | "going"
    | "checked_in"
    | "past"
    | "applications_open"
    | "draft"
    | "pending"
    | "waitlisted"
    | "register_by"
    | "not_selected"
    | "applications_closed"
    | "offer_expired"
    | "canceled";
  date?: string;
  /** Replaces the status's label, as for a draft event (`DRAFT_EVENT_BADGE`). */
  label?: string;
}

/**
 * The event fields a timeline card shows. The portal narrows its rows to these
 * on the server (`toTimelineEvent`), so the client timeline never receives a
 * rich description, an agenda or a draft's working document.
 */
export type TimelineEvent = Pick<
  EventRow,
  "id" | "slug" | "name" | "starts_at" | "ends_at" | "location_building" | "location_room" | "image_url"
>;

export interface EventGroup {
  key: string;
  label: string;
  events: TimelineEvent[];
}
