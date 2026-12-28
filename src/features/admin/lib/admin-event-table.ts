import type { EventRow } from "@/lib/supabase/models";

export interface AdminEventTableRow {
  event: EventRow;
  registrationCount: number;
  registrationOpen: boolean;
  /** Submitted applications awaiting a decision for application events. */
  applicationsToReview?: number;
}

export type RegistrationStatus = "open" | "closed" | "not-applicable";

export const REGISTRATION_LABELS = {
  open: "Open",
  closed: "Closed",
  "not-applicable": "N/A",
} satisfies Record<RegistrationStatus, string>;

/** A draft takes no registrations, so it has no registration status. */
export function getRegistrationStatus(row: AdminEventTableRow): RegistrationStatus {
  if (row.event.status === "draft") return "not-applicable";
  return row.registrationOpen ? "open" : "closed";
}
