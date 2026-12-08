// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
}));
vi.mock("@/components/shared/FlowLink", () => ({
  FlowLink: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

import type { MembershipTypeRow } from "@/lib/supabase/models";
import { MembershipPlans } from "./MembershipPlans";

const TIERS = [
  { id: "t1", slug: "student-annual", name: "Student annual", price: 1500, description: "A full year." },
  { id: "t2", slug: "student-term", name: "Student term", price: 1000, description: "" },
] as unknown as MembershipTypeRow[];

afterEach(() => {
  cleanup();
  replace.mockClear();
});

describe("MembershipPlans", () => {
  it("offers the tiers as one radio group named by the heading", () => {
    render(<MembershipPlans membershipTiers={TIERS} userType="ubcStudent" />);
    const group = screen.getByRole("radiogroup", { name: "Choose your membership" });
    expect(group).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: /Student annual/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("keeps Next off until a tier is picked, then goes to its checkout", () => {
    render(<MembershipPlans membershipTiers={TIERS} userType="ubcStudent" returnTo="/portal/events" />);
    const next = screen.getByRole("button", { name: "Next" });
    expect(next.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: /Student term/ }));
    expect(screen.getByRole("radio", { name: /Student term/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(next);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0][0]).toMatch(/^\/portal\/membership\/student-term\/checkout/);
  });
});
