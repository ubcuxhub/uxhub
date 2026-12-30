// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EventPricing } from "./EventPricing";
import { EventMarketing, EventFeatured } from "./EventMarketing";
import { defaultFormState, type EventFormState } from "./event-form-schema";

beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(cleanup);

const TIERS = [
  { id: "e", name: "explorer", active: true },
  { id: "i", name: "innovator", active: true },
  { id: "old", name: "founder", active: false },
];

function Form({ tierPrices = {}, legacy = false, locked = false, showErrors = false, missingPrices = false }: { tierPrices?: Record<string, string>; legacy?: boolean; locked?: boolean; showErrors?: boolean; missingPrices?: boolean }) {
  const [state, setState] = useState<EventFormState>({ ...defaultFormState, page_slug: "design-sprint", tier_prices: tierPrices, pricing_mode: legacy ? "legacy" : "free", regular_price: missingPrices ? "" : "10", member_price: missingPrices ? "" : "5" });
  const change = <K extends keyof EventFormState>(field: K, value: EventFormState[K]) => setState(current => ({ ...current, [field]: value }));
  return <><EventMarketing showErrors={showErrors} state={state} urlLocked={locked} onChange={change} /><EventFeatured state={state} onChange={change} /><EventPricing showErrors={showErrors} state={state} tiers={TIERS} onChange={change} /></>;
}

describe("event configuration controls", () => {
  it("selects Free/Paid cards and retains the amount when switching", () => {
    render(<Form />);
    expect(screen.getByRole("radio", { name: /^Free/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    fireEvent.change(screen.getByLabelText("Non-member price (CAD)"), { target: { value: "12.50" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Free/ }));
    expect(screen.queryByLabelText("Non-member price (CAD)")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    expect(screen.getByLabelText("Non-member price (CAD)")).toHaveProperty("value", "12.50");
  });
  it("links invalid configuration errors to the relevant fields after validation", () => {
    render(<Form showErrors />);
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    const amount = screen.getByLabelText("Non-member price (CAD)");
    fireEvent.change(amount, { target: { value: "1.001" } });
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(amount.getAttribute("aria-describedby")!.split(" ").at(-1)!)?.textContent).toContain("two decimal places");
    fireEvent.click(screen.getByRole("radio", { name: /^Another website/ }));
    expect(screen.getByLabelText("Website URL").getAttribute("aria-invalid")).toBe("true");
  });
  it("gives each membership on sale a price from 0.00, and keeps it when switching to Free", () => {
    render(<Form />);
    expect(screen.queryByRole("group", { name: /Member prices/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    expect(screen.getByRole("group", { name: "Member prices (CAD)" })).toBeTruthy();
    expect(screen.getByLabelText("Innovator")).toHaveProperty("value", "0.00");
    expect(screen.queryByLabelText(/Founder/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Explorer"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("radio", { name: /^Free/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    expect(screen.getByLabelText("Explorer")).toHaveProperty("value", "7");
  });
  it("shows an inactive membership that already has a price", () => {
    render(<Form tierPrices={{ old: "4" }} />);
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    expect(screen.getByLabelText("Founder (inactive)")).toHaveProperty("value", "4");
  });
  it("refuses a member price above the non-member price, at its field", () => {
    render(<Form showErrors tierPrices={{ e: "12" }} />);
    fireEvent.click(screen.getByRole("radio", { name: /^Paid/ }));
    fireEvent.change(screen.getByLabelText("Non-member price (CAD)"), { target: { value: "10" } });
    expect(screen.getByLabelText("Explorer").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Member prices can’t be more than the non-member price.")).toBeTruthy();
    expect(screen.getByLabelText("Innovator").getAttribute("aria-invalid")).not.toBe("true");
  });
  it("notes who already joined, without locking anything", () => {
    const impact = { registered: 12, paidTickets: 8, heldOffers: 1, decisionsReleased: false, paymentsInProgress: 0 };
    render(<EventPricing state={{ ...defaultFormState, pricing_mode: "paid", pricing_amount: "10" }} tiers={TIERS} impact={impact} onChange={() => {}} />);
    expect(screen.getByRole("note").textContent).toBe("12 people are registered · 1 accepted applicant hasn’t confirmed. If you change a price, you’ll see who it affects before it saves.");
    expect(screen.getByLabelText("Non-member price (CAD)")).toHaveProperty("disabled", false);
    expect(screen.getByRole("radio", { name: /^Free/ })).toHaveProperty("disabled", false);
  });
  it("requires explicit configuration to leave legacy pricing", () => {
    render(<Form legacy />);
    expect(screen.queryByRole("radio", { name: /^Paid/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Configure Free/Paid pricing" }));
    expect(screen.getByRole("radio", { name: /^Paid/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByLabelText("Non-member price (CAD)")).toHaveProperty("value", "10");
  });
  it("keeps missing legacy prices unset when configuring pricing", () => {
    render(<Form legacy missingPrices />);
    expect(screen.getByText("Non-members: Not set · Members: Not set")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Configure Free/Paid pricing" }));
    expect(screen.getByRole("radio", { name: /^Paid/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByLabelText("Non-member price (CAD)")).toHaveProperty("value", "");
  });
  it("disables the hosted URL after publication, but not pricing", () => {
    render(<Form legacy locked />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.getByRole("button", { name: /Configure Free/ })).toBeTruthy();
    expect(screen.getByLabelText("Page URL")).toHaveProperty("disabled", true);
    expect(screen.getByText("The page URL is locked after first publication.")).not.toBeNull();
  });
  it("switches destinations, preserves external input, and saves a featured choice without claiming Home delivery", () => {
    render(<Form />);
    fireEvent.click(screen.getByRole("radio", { name: /^Another website/ }));
    fireEvent.change(screen.getByLabelText("Website URL"), { target: { value: "https://devpost.com/design" } });
    fireEvent.click(screen.getByRole("switch", { name: "Marketing page" }));
    expect(screen.queryByLabelText("Website URL")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Marketing page" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Another website/ }));
    expect(screen.getByLabelText("Website URL")).toHaveProperty("value", "https://devpost.com/design");
    fireEvent.click(screen.getByRole("switch", { name: "Feature on the portal home" }));
    expect(screen.getByRole("switch", { name: "Feature on the portal home" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/soonest featured event on their portal home/)).not.toBeNull();
  });
});
