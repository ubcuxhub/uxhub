import { memberPriceFor, type MemberPricedEvent } from "@/features/events/lib/tier-prices";

/**
 * Prices can change at any time (docs/event-states.md, "Changing prices").
 * These are the people a change reaches, for the builder's note and the
 * confirmation it asks for.
 */
export interface EventPriceImpact {
  /** People with a ticket. They keep what they paid. */
  registered: number;
  /** Tickets bought with money that isn't fully refunded. */
  paidTickets: number;
  /** Accepted, unexpired offers without a ticket. They pay the price at checkout. */
  heldOffers: number;
  decisionsReleased: boolean;
  /** Live purchases without a ticket yet. They keep the price they started with. */
  paymentsInProgress: number;
}

/** The impact of one change: `lowers` when anyone's price goes down. */
export type EventPriceChange = EventPriceImpact & { lowers: boolean };

export function priceChangeAffectsAnyone(impact: EventPriceImpact): boolean {
  return impact.registered + impact.heldOffers + impact.paymentsInProgress > 0;
}

/**
 * Compares what non-members and each membership pay, so storing 0 for a
 * membership that already paid nothing isn't a change. `null` when nobody's
 * price moves.
 */
export function comparePrices(
  before: MemberPricedEvent,
  after: MemberPricedEvent,
  membershipTypeIds: readonly string[],
): { lowers: boolean } | null {
  const prices = (event: MemberPricedEvent) => [
    event.regular_price,
    ...membershipTypeIds.map((id) => memberPriceFor(event, id)),
  ];
  const next = prices(after);
  const moved = prices(before)
    .map((price, index) => [price, next[index]] as const)
    .filter(([from, to]) => from !== to);
  if (moved.length === 0) return null;
  return { lowers: moved.some(([from, to]) => from !== null && to !== null && to < from) };
}

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** The builder's note, before anything changes; `null` when nobody is affected. */
export function priceImpactNote(impact: EventPriceImpact): string | null {
  if (!priceChangeAffectsAnyone(impact)) return null;
  const people = [
    impact.registered > 0 && `${count(impact.registered, "person is", "people are")} registered`,
    impact.heldOffers > 0 && `${count(impact.heldOffers, "accepted applicant hasn’t", "accepted applicants haven’t")} confirmed`,
    impact.paymentsInProgress > 0 && `${count(impact.paymentsInProgress, "payment is", "payments are")} in progress`,
  ].filter((part): part is string => Boolean(part));
  return `${people.join(" · ")}. If you change a price, you’ll see who it affects before it saves.`;
}

/** What the confirmation says, with only the lines that apply. */
export function priceChangeConsequences(change: EventPriceChange): string[] {
  return [
    change.registered > 0 &&
      `${count(change.registered, "person is", "people are")} already registered. They keep their tickets and what they paid.`,
    change.lowers && change.paidTickets > 0 &&
      `${count(change.paidTickets, "person has", "people have")} paid for a ticket. They are not refunded automatically.`,
    change.paymentsInProgress > 0 &&
      `${count(change.paymentsInProgress, "payment is", "payments are")} in progress, at the price shown when checkout started.`,
    change.heldOffers > 0 &&
      `${count(change.heldOffers, "accepted applicant hasn’t", "accepted applicants haven’t")} confirmed yet. They’ll pay the new price at checkout.${change.decisionsReleased ? "" : " Decisions aren’t released yet."}`,
  ].filter((line): line is string => Boolean(line));
}
