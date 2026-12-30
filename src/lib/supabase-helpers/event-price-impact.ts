import type { EventPriceImpact } from "@/features/admin/lib/event-price-change";
import type { MemberPricedEvent } from "@/features/events/lib/tier-prices";
import { fetchEventLifecycleCounts } from "./event-lifecycle";
import { TABLES } from "./tables";
import type { DbClient } from "./types";

/**
 * Who a price change reaches (see `EventPriceImpact`). Service role only:
 * call it after `requireAdmin()`.
 */
export async function fetchEventPriceImpact(serviceClient: DbClient, eventId: string): Promise<EventPriceImpact> {
  const [seats, lifecycle, released, unfulfilled] = await Promise.all([
    serviceClient.rpc("event_seat_counts_unfiltered", { p_event_ids: [eventId] }),
    fetchEventLifecycleCounts(serviceClient, eventId),
    serviceClient.rpc("application_decisions_released", { p_event_id: eventId }),
    serviceClient
      .from(TABLES.purchases)
      .select("status, amount_cents, refunded_cents, event_tickets(id)")
      .eq("event_id", eventId)
      .in("status", ["pending", "authorized", "completed"])
      .is("fulfilled_at", null),
  ]);
  for (const result of [seats, released, unfulfilled]) if (result.error) throw result.error;

  const row = seats.data?.[0];
  return {
    registered: row?.tickets ?? 0,
    paidTickets: lifecycle.paidTickets,
    heldOffers: row?.held_offers ?? 0,
    decisionsReleased: released.data ?? true,
    paymentsInProgress: (unfulfilled.data ?? []).filter(
      (purchase) =>
        [purchase.event_tickets].flat().filter(Boolean).length === 0 &&
        (purchase.status !== "completed" || purchase.refunded_cents < purchase.amount_cents),
    ).length,
  };
}

/** The prices in force: the event's own columns, never its working document. */
export async function fetchEventPrices(client: DbClient, eventId: string): Promise<MemberPricedEvent | null> {
  const { data, error } = await client
    .from(TABLES.events)
    .select("regular_price, member_price, tier_prices")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw error;
  return data;
}
