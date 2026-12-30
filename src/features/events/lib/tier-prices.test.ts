import { describe, expect, it } from "vitest";

import { applicationFeeNote, memberPriceLines, parseTierPrices, pricedTiers } from "./tier-prices";

const tiers = [
  { id: "e", name: "explorer", active: true },
  { id: "i", name: "innovator", active: true },
  { id: "n", name: "nonUbc", active: true },
  { id: "old", name: "founder", active: false },
];
const event = { regular_price: 10, member_price: 0, tier_prices: {} };

describe("parseTierPrices", () => {
  it("keeps only prices", () => {
    expect(parseTierPrices({ e: 7, i: "7", n: null })).toEqual({ e: 7 });
    for (const value of [null, undefined, [], "x"]) expect(parseTierPrices(value)).toEqual({});
  });
});

describe("pricedTiers", () => {
  it("adds an inactive membership only once it has a price", () => {
    expect(pricedTiers(tiers, {}).map((tier) => tier.id)).toEqual(["e", "i", "n"]);
    expect(pricedTiers(tiers, { old: 4 }).map((tier) => tier.id)).toEqual(["e", "i", "n", "old"]);
  });
});

describe("memberPriceLines", () => {
  it("speaks of all members while they pay the same", () => {
    expect(memberPriceLines(event, tiers)).toEqual(["Free for members"]);
    expect(memberPriceLines({ ...event, tier_prices: { e: 5, i: 5, n: 5 } }, tiers, "UX Hub members")).toEqual(["$5.00 for UX Hub members"]);
    expect(memberPriceLines({ ...event, tier_prices: { e: 10, i: 10, n: 10 } }, tiers)).toEqual([]);
  });

  it("groups memberships by price, cheapest first, without those that pay the regular price", () => {
    expect(memberPriceLines({ ...event, tier_prices: { e: 7 } }, tiers)).toEqual(["Free for Innovator and Non UBC members", "$7.00 for Explorer members"]);
    expect(memberPriceLines({ ...event, tier_prices: { e: 10, old: 0 } }, tiers)).toEqual(["Free for Innovator, Non UBC and Founder members"]);
  });

  it("still gives the member price when the memberships aren't known", () => {
    expect(memberPriceLines({ ...event, member_price: 5 }, [])).toEqual(["$5.00 for members"]);
    expect(memberPriceLines({ ...event, member_price: null }, [])).toEqual([]);
  });
});

describe("applicationFeeNote", () => {
  const depends = "The price depends on your membership when you confirm.";

  it("gives a member, a free member and a non-member their own fee", () => {
    expect(applicationFeeNote(event, { amount: 7, isMember: true }, "explorer"))
      .toBe(`You’re an Explorer member. If you’re accepted, you’ll pay $7.00 to confirm your spot. ${depends}`);
    expect(applicationFeeNote(event, { amount: 0, isMember: true }, "nonUbc"))
      .toBe(`You’re a Non UBC member. If you’re accepted, confirming your spot is free. ${depends}`);
    expect(applicationFeeNote(event, { amount: 10, isMember: false }, null))
      .toBe(`You don’t have an active membership. If you’re accepted, you’ll pay $10.00 to confirm your spot. ${depends}`);
    expect(applicationFeeNote(event, { amount: 5, isMember: true }, null)).toContain("You’re a UX Hub member.");
  });

  it("says nothing on a free or unpriced event", () => {
    expect(applicationFeeNote({ ...event, regular_price: 0 }, { amount: 0, isMember: false }, null)).toBeNull();
    expect(applicationFeeNote({ ...event, regular_price: null }, { amount: null, isMember: false }, null)).toBeNull();
  });
});
