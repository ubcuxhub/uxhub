"use server";

import { requireAdmin } from "@/lib/auth/guards";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchEventPriceImpact, fetchEventPrices } from "@/lib/supabase-helpers/event-price-impact";
import { fetchMembershipTypes } from "@/lib/supabase-helpers/memberships";
import { isUuid } from "@/lib/uuid";
import { comparePrices, priceChangeAffectsAnyone, type EventPriceChange } from "./lib/event-price-change";

/** Prices as a builder save sends them. */
export interface EventPricesInput {
  regular_price: number;
  member_price: number;
  tier_prices: Record<string, number | null>;
}

/**
 * What saving these prices would do to people who already registered, hold an
 * offer or are paying, by the event's stored prices and the counts right now.
 * `null` when no price changes or nobody is affected, so there's nothing to
 * confirm. Read-only.
 */
export async function checkEventPriceChangeAction(
  eventId: string,
  prices: EventPricesInput,
): Promise<EventPriceChange | null> {
  await requireAdmin();
  if (typeof eventId !== "string" || !isUuid(eventId)) return null;
  const [current, tiers] = await Promise.all([
    fetchEventPrices(supabaseAdmin, eventId),
    fetchMembershipTypes(supabaseAdmin, { includeInactive: true }),
  ]);
  const change = current && comparePrices(current, prices, tiers.map((tier) => tier.id));
  if (!change) return null;
  const impact = await fetchEventPriceImpact(supabaseAdmin, eventId);
  return priceChangeAffectsAnyone(impact) ? { ...impact, ...change } : null;
}
