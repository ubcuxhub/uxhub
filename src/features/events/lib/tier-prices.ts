import { formatMembershipTypeName } from "@/features/memberships/lib/display";
import { formatPrice } from "@/lib/money";
import type { EventRow, MembershipTypeRow } from "@/lib/supabase/models";

/**
 * An event's ticket price for each membership (`events.tier_prices`): dollars
 * by `membership_types.id`. A membership without its own price pays
 * `member_price`, as in the database's `event_checkout_amount`.
 */

/** What a price line needs to know about a membership. */
export type PricedTier = Pick<MembershipTypeRow, "id" | "name" | "active">;

export type MemberPricedEvent = Pick<EventRow, "regular_price" | "member_price" | "tier_prices">;

/** The stored map, without anything that isn't a price. */
export function parseTierPrices(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number"),
  );
}

/** What an active member of one membership pays; `null` until pricing is set. */
export function memberPriceFor(
  event: Pick<EventRow, "member_price" | "tier_prices">,
  membershipTypeId: string,
): number | null {
  return parseTierPrices(event.tier_prices)[membershipTypeId] ?? event.member_price;
}

/** The memberships an event prices: those on sale, and any other with a saved price. */
export function pricedTiers<T extends PricedTier>(tiers: readonly T[], prices: Record<string, unknown>): T[] {
  return tiers.filter((tier) => tier.active || tier.id in prices);
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * What members pay, cheapest first: "Free for Innovator and Faculty members",
 * "$7.00 for Explorer members". One line for `everyone` when every membership
 * pays the same. A membership that pays the regular price is left out, so the
 * list is empty when no member pays less.
 */
export function memberPriceLines(
  event: MemberPricedEvent,
  tiers: readonly PricedTier[],
  everyone = "members",
): string[] {
  const groups = new Map<number, string[]>();
  for (const tier of pricedTiers(tiers, parseTierPrices(event.tier_prices))) {
    const price = memberPriceFor(event, tier.id);
    if (price === null) continue;
    groups.set(price, [...(groups.get(price) ?? []), formatMembershipTypeName(tier.name)]);
  }
  if (groups.size === 0 && event.member_price !== null) groups.set(event.member_price, []);

  return [...groups]
    .filter(([price]) => price !== event.regular_price)
    .sort(([a], [b]) => a - b)
    .map(([price, names]) =>
      `${formatPrice(price)} for ${groups.size === 1 ? everyone : `${joinNames(names)} members`}`,
    );
}

/**
 * The fee line on an application form, or `null` when the event is free or
 * unpriced. `price` is what the applicant would pay now, from the checkout's
 * rule (`eventPriceFor`). Their membership can change before they confirm, so
 * it says what the fee depends on.
 */
export function applicationFeeNote(
  event: MemberPricedEvent,
  price: { amount: number | null; isMember: boolean },
  tierName: string | null,
): string | null {
  const prices = [event.regular_price, event.member_price, ...Object.values(parseTierPrices(event.tier_prices))];
  if (price.amount === null || !prices.some((value) => Number(value) > 0)) return null;

  const tier = tierName ? formatMembershipTypeName(tierName) : null;
  const who = !price.isMember
    ? "You don’t have an active membership."
    : tier
      ? `You’re ${/^[aeio]/i.test(tier) ? "an" : "a"} ${tier} member.`
      : "You’re a UX Hub member.";
  const fee = price.amount === 0
    ? "confirming your spot is free"
    : `you’ll pay ${formatPrice(price.amount)} to confirm your spot`;
  return `${who} If you’re accepted, ${fee}. The price depends on your membership when you confirm.`;
}
