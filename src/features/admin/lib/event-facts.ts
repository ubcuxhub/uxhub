import { memberPriceLines, type MemberPricedEvent, type PricedTier } from "@/features/events/lib/tier-prices";
import { formatPrice } from "@/lib/money";

/**
 * As the database's `event_has_ended`: a published event whose end (or start,
 * without one) is at or before `now`. A draft never reads as ended.
 */
export function eventHasEnded(
  event: { status: string; starts_at?: string | null; ends_at?: string | null },
  now: Date | number = Date.now(),
): boolean {
  const end = event.ends_at || event.starts_at;
  return event.status === "active" && !!end && Date.parse(end) <= Number(now);
}

/**
 * "Free", "$15.00", or "$15.00 · $10.00 for members", with one part per price
 * when memberships pay different ones; "Not set" without a price.
 */
export function describeEventPrice(event: MemberPricedEvent, tiers: readonly PricedTier[]): string {
  const regular = formatPrice(event.regular_price);
  if (!regular) return "Not set";
  return [regular, ...memberPriceLines(event, tiers)].join(" · ");
}
