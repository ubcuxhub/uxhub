import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), prices: vi.fn(), impact: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/supabase-helpers/event-price-impact", () => ({ fetchEventPrices: mocks.prices, fetchEventPriceImpact: mocks.impact }));
vi.mock("@/lib/supabase-helpers/memberships", () => ({ fetchMembershipTypes: async () => [{ id: "a" }] }));
import { checkEventPriceChangeAction } from "./event-price-actions";

const id = "123e4567-e89b-12d3-a456-426614174000";
const impact = { registered: 1, paidTickets: 0, heldOffers: 0, decisionsReleased: true, paymentsInProgress: 0 };
const next = { regular_price: 10, member_price: 0, tier_prices: { a: 7 } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.prices.mockResolvedValue({ regular_price: 0, member_price: 0, tier_prices: {} });
  mocks.impact.mockResolvedValue(impact);
});

it("reports a change with who it affects", async () => {
  expect(await checkEventPriceChangeAction(id, next)).toEqual({ ...impact, lowers: false });
});

it("has nothing to confirm when no price moves or nobody is affected", async () => {
  expect(await checkEventPriceChangeAction(id, { regular_price: 0, member_price: 0, tier_prices: { a: 0 } })).toBeNull();
  expect(mocks.impact).not.toHaveBeenCalled();
  mocks.impact.mockResolvedValue({ ...impact, registered: 0 });
  expect(await checkEventPriceChangeAction(id, next)).toBeNull();
});

it("is for admins only", async () => {
  mocks.requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
  await expect(checkEventPriceChangeAction(id, next)).rejects.toThrow("NEXT_REDIRECT");
  expect(mocks.prices).not.toHaveBeenCalled();
});
