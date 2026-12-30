import { describe, expect, it } from "vitest";
import { comparePrices, priceChangeConsequences, priceImpactNote } from "./event-price-change";

const prices = (regular_price: number | null, tier_prices = {}, member_price = 0) => ({ regular_price, member_price, tier_prices });
const nobody = { registered: 0, paidTickets: 0, heldOffers: 0, decisionsReleased: true, paymentsInProgress: 0 };

describe("comparePrices", () => {
  it("compares what each membership pays, not how it's stored", () => {
    expect(comparePrices(prices(10), prices(10, { a: 0 }), ["a", "b"])).toBeNull();
    expect(comparePrices(prices(10, { a: 7 }), prices(10, { a: 7, b: 0 }), ["a", "b"])).toBeNull();
    expect(comparePrices(prices(0), prices(0), ["a"])).toBeNull();
  });

  it("finds a change for non-members or any one membership, and whether it lowers a price", () => {
    expect(comparePrices(prices(0), prices(10, { a: 7 }), ["a"])).toEqual({ lowers: false });
    expect(comparePrices(prices(10, { a: 7 }), prices(10), ["a"])).toEqual({ lowers: true });
    expect(comparePrices(prices(10, { a: 2 }), prices(8, { a: 3 }), ["a"])).toEqual({ lowers: true });
    expect(comparePrices(prices(null), prices(10), [])).toEqual({ lowers: false });
    expect(comparePrices(prices(10, {}, 5), prices(10), ["a"])).toEqual({ lowers: true });
  });
});

describe("price change copy", () => {
  it("says only what applies", () => {
    expect(priceImpactNote(nobody)).toBeNull();
    expect(priceChangeConsequences({ ...nobody, registered: 1, lowers: false })).toEqual([
      "1 person is already registered. They keep their tickets and what they paid.",
    ]);
    expect(priceChangeConsequences({ ...nobody, heldOffers: 2, lowers: false })).toEqual([
      "2 accepted applicants haven’t confirmed yet. They’ll pay the new price at checkout.",
    ]);
  });

  it("warns about refunds only when paid tickets exist and a price drops", () => {
    const paid = { registered: 12, paidTickets: 8, heldOffers: 1, decisionsReleased: false, paymentsInProgress: 1 };
    expect(priceChangeConsequences({ ...paid, lowers: true })).toEqual([
      "12 people are already registered. They keep their tickets and what they paid.",
      "8 people have paid for a ticket. They are not refunded automatically.",
      "1 payment is in progress, at the price shown when checkout started.",
      "1 accepted applicant hasn’t confirmed yet. They’ll pay the new price at checkout. Decisions aren’t released yet.",
    ]);
    expect(priceChangeConsequences({ ...paid, lowers: false }).join()).not.toMatch(/refunded/);
    expect(priceChangeConsequences({ ...paid, paidTickets: 0, lowers: true }).join()).not.toMatch(/refunded/);
  });
});
