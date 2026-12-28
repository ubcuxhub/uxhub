import type { AdminEventTableRow } from "@/features/admin/lib/admin-event-table";
import { eventPresentation } from "@/features/admin/lib/event-presentation";
import { registrationWindow } from "@/features/admin/lib/event-registration-window";
import type { EventRow } from "@/lib/supabase/models";

import { assertAdminClient } from "./admin-access";
import { fetchInBatches, inIdOrder } from "./by-ids";
import { fetchSubmittedApplicationCounts } from "./event-application-review-counts";
import { fetchEventSeatCounts } from "./event-tickets";
import { TABLES } from "./tables";
import type { DbClient } from "./types";

/**
 * The Manage events table's rows for `events`, in the same order: each with
 * its tickets, whether registration is open and the applications to review.
 * The table and its CSV export both build their rows here, so they agree.
 */
export async function fetchAdminEventTableRows(
  supabase: DbClient,
  events: EventRow[],
  now: Date = new Date()
): Promise<AdminEventTableRow[]> {
  // One aggregate call rather than a head-count per event: the per-event form
  // meant a thirty-event dashboard opened thirty concurrent PostgREST requests.
  // Likewise one query for every application event's pending reviews.
  const [seatCounts, toReview] = await Promise.all([
    fetchEventSeatCounts(supabase, events.map((event) => event.id)),
    fetchSubmittedApplicationCounts(
      supabase,
      events.filter((event) => event.requires_application).map((event) => event.id)
    ),
  ]);

  return events.map((event) => ({
    event,
    registrationCount: seatCounts.get(event.id)?.tickets ?? 0,
    registrationOpen: registrationWindow(event, now) === "open",
    applicationsToReview: toReview.get(event.id) ?? 0,
  }));
}

/** The table rows of the events `ids` names, in that order, read fresh for an export. */
export async function fetchEventExport(
  supabase: DbClient,
  ids: readonly string[],
  now: Date = new Date()
): Promise<AdminEventTableRow[]> {
  await assertAdminClient(supabase);
  const rows = await fetchInBatches(ids, async (batch) => {
    const { data, error } = await supabase.from(TABLES.events).select("*").in("id", batch);
    if (error) throw error;
    return fetchAdminEventTableRows(supabase, data.map(eventPresentation), now);
  });
  return inIdOrder(ids, rows, (row) => row.event.id);
}
