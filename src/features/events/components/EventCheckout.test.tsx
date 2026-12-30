// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EventCheckout } from "./EventCheckout";
import type { EventRow, UserInfoRow } from "@/lib/supabase/models";

const context = vi.hoisted(() => ({ membershipTermEndsAt: null as string | null }));
vi.mock("@/lib/auth/user-context", () => ({ useUser: () => context }));
vi.mock("@/components/shared/FlowDialog", () => ({ useFlowDialog: () => ({ close: vi.fn() }) }));
vi.mock("@/components/shared/CheckoutLayout", () => ({
  CheckoutLayout: ({ price, item, notice, payment }: { price: number; item: { details: string }; notice?: ReactNode; payment: { disabled?: boolean; disabledMessage?: string | null } }) => (
    <div><div role="status">{price}</div><p>{item.details}</p>{notice}<button disabled={payment.disabled}>Checkout</button><span>{payment.disabledMessage}</span></div>
  ),
}));
afterEach(() => { cleanup(); context.membershipTermEndsAt = null; });

it.each([
  ["figma", "2099-01-01", null, 0],
  ["figma", "2000-01-01", null, 12.5],
  ["figma", "2099-01-01", "2000-01-01", 12.5],
  ["legacy", "2000-01-01", null, 5],
] as const)("quotes %s pricing with expiry %s and term %s", (policy, expiry, term, expected) => {
  context.membershipTermEndsAt = term;
  const event = { name: "Design Sprint", pricing_policy: policy, member_price: policy === "figma" ? 0 : 5, regular_price: 12.5 } as EventRow;
  const user = { membership_type_id: "tier", membership_expires_at: expiry } as UserInfoRow;
  render(<EventCheckout disabledMessage={null} event={event} formattedDate={null} slug="sprint" user={user} />);
  expect(screen.getByRole("status").textContent).toBe(String(expected));
});

it.each([
  [0, true],
  [7, true],
  [12.5, false],
] as const)("quotes a membership's own $%s, saying a member price applied only when it's lower: %s", (price, applied) => {
  const event = { name: "UXathon", pricing_policy: "figma", member_price: 0, regular_price: 12.5, tier_prices: { tier: price } } as unknown as EventRow;
  const user = { membership_type_id: "tier", membership_expires_at: "2099-01-01" } as UserInfoRow;
  render(<EventCheckout disabledMessage={null} event={event} formattedDate={null} slug="uxathon" user={user} />);
  expect(screen.getByRole("status").textContent).toBe(String(price));
  expect(Boolean(screen.queryByText("Member price applied"))).toBe(applied);
});

// A draft gets the checkout a member gets; the database refuses a paid one.
it.each([
  ["free", 0, true],
  ["paid", 12.5, false],
] as const)("gives a %s draft the normal checkout, enabled only when free", (_label, regular, enabled) => {
  const event = { name: "Draft Sprint", status: "draft", pricing_policy: "figma", member_price: 0, regular_price: regular } as EventRow;
  const user = { membership_type_id: null, membership_expires_at: null } as UserInfoRow;
  render(<EventCheckout disabledMessage={null} event={event} formattedDate={null} slug="draft-sprint" user={user} />);
  expect(screen.getByRole("status").textContent).toBe(String(regular));
  expect((screen.getByRole("button", { name: "Checkout" }) as HTMLButtonElement).disabled).toBe(!enabled);
  expect(Boolean(screen.queryByText("Paid events take registrations once they’re published."))).toBe(!enabled);
  expect(screen.queryByText(/Test registration|UX Hub execs only|This creates a real registration/)).toBeNull();
});

it("keeps the route's own reason first on a draft", () => {
  const event = { name: "Draft Sprint", status: "draft", pricing_policy: "figma", member_price: 0, regular_price: 0, requires_application: true } as EventRow;
  const user = { membership_type_id: null, membership_expires_at: null } as UserInfoRow;
  render(<EventCheckout disabledMessage="Apply first." event={event} formattedDate={null} slug="draft-sprint" user={user} />);
  expect((screen.getByRole("button", { name: "Checkout" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Apply first.")).toBeTruthy();
});
