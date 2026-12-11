// The page's facts that come from the event rather than the original site's copy: the deadline,
// the start day and the dates in the loader. All in Pacific time, through @/lib/date, so the
// server and every browser print the same text.
import type { EventState } from "@/features/events/lib/event-states";
import { formatEventDate, formatEventDateLabel, formatEventTime } from "@/lib/date";
import type { EventRow } from "@/lib/supabase/models";

type DeadlineEvent = Pick<EventRow, "registration_closes_at" | "starts_at" | "requires_application">;

/** When applications (or registration) close, ready to print. */
export interface Deadline {
  /** The instant, in milliseconds, for the countdown. */
  at: number;
  /** "Applications close" or, for an event without applications, "Registration closes". */
  lead: string;
  /** "Dec 26, 2026" */
  short: string;
  /** "December 26, 2026" */
  long: string;
  /** "11:59 PM" (Pacific) */
  time: string;
}

/**
 * The close the visitor can still make. An open window has it on the state (`closesAt`); before
 * the window opens it's the event's own close (registration also falls back to the start, as
 * `eventStateFor` does). Closed, full, past or canceled: none, so the page drops the line.
 */
export function deadlineFor(event: DeadlineEvent, state: EventState): Deadline | null {
  let iso: string | null = null;
  if ("closesAt" in state) iso = state.closesAt;
  else if (state.kind === "app-upcoming") iso = event.registration_closes_at;
  else if (state.kind === "reg-upcoming") iso = event.registration_closes_at ?? event.starts_at;
  return formatDeadline(iso, event.requires_application);
}

/** `iso` as the page prints it. `null` without a valid time. */
export function formatDeadline(iso: string | null | undefined, requiresApplication: boolean): Deadline | null {
  const at = iso ? Date.parse(iso) : NaN;
  if (!iso || Number.isNaN(at)) return null;
  return {
    at,
    lead: requiresApplication ? "Applications close" : "Registration closes",
    short: formatEventDate(iso, { month: "short" })!,
    long: formatEventDate(iso)!,
    time: formatEventTime(iso)!,
  };
}

/** "Applications close Dec 26, 2026 at 11:59 PM PT." */
export const deadlineSentence = (d: Deadline) => `${d.lead} ${d.short} at ${d.time} PT.`;

/** The loader's final date: "Jan 9–10, 2027". `null` without a start. */
export function loaderDates(event: Pick<EventRow, "starts_at" | "ends_at">): string | null {
  const label = formatEventDateLabel(event.starts_at, event.ends_at);
  if (!label) return null;
  // Across a year the label already names both years ("Dec 30, 2026–Jan 2, 2027").
  return label.includes(",") ? label : `${label}, ${formatEventDate(event.starts_at, { month: undefined, day: undefined })}`;
}

/** The Apply card's start day: "January 9". `null` without a start. */
export const startDay = (event: Pick<EventRow, "starts_at">) => formatEventDate(event.starts_at, { year: undefined });
