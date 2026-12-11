// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/events/uxathon-2027" }));

import { ApplyButton } from "./ApplyButton";

afterEach(cleanup);

describe("ApplyButton", () => {
  it("links to the portal for a link action, labelled Apply now →", () => {
    render(<ApplyButton action={{ kind: "link", label: "Apply", href: "/portal/events/uxathon-2027/apply" }} />);
    const link = screen.getByRole("link", { name: "Apply now" });
    expect(link.getAttribute("href")).toBe("/portal/events/uxathon-2027/apply");
    expect(link.className).toBe("btn");
    // the arrow is decoration
    expect(link.querySelector("i")?.getAttribute("aria-hidden")).toBe("true");
    expect(link.textContent).toBe("Apply now →");
  });

  it("keeps any other label as it is", () => {
    render(<ApplyButton action={{ kind: "link", label: "Continue Application", href: "/portal/events/uxathon-2027/apply" }} />);
    const link = screen.getByRole("link", { name: "Continue Application" });
    expect(link.textContent).toBe("Continue Application");
    expect(link.querySelector("i")).toBeNull();
  });

  it("opens the registration flow for a checkout action, returning to this page", () => {
    render(<ApplyButton action={{ kind: "checkout", label: "Register Now", href: "/portal/events/uxathon-2027/checkout" }} />);
    const link = screen.getByRole("link", { name: "Register Now" });
    expect(link.getAttribute("href")).toBe(
      `/portal/events/uxathon-2027/checkout?returnTo=${encodeURIComponent("/events/uxathon-2027")}`,
    );
    expect(link.className).toBe("btn");
  });

  it("is a disabled button that says why for a disabled action", () => {
    render(<ApplyButton action={{ kind: "disabled", label: "Applications Closed" }} />);
    const button = screen.getByRole("button", { name: "Applications Closed" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.className).toBe("btn");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps Apply now → on a disabled Apply", () => {
    render(<ApplyButton action={{ kind: "disabled", label: "Apply" }} />);
    expect(screen.getByRole("button", { name: "Apply now" }).textContent).toBe("Apply now →");
  });
});
