// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { EMPTY_DECISION_MESSAGES, type DecisionMessages } from "@/lib/decision-messages";
import { plainDescription } from "@/lib/event-description";

const mocks = vi.hoisted(() => ({ send: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("../../decision-email-actions", () => ({ sendTestDecisionEmailAction: mocks.send }));
vi.mock("@/components/ui/toast", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/components/shared/Hubbo", () => ({ Hubbo: () => null }));

const { DecisionEmails } = await import("./DecisionEmails");

const onChange = vi.fn();
function Form({ initial = EMPTY_DECISION_MESSAGES }: { initial?: DecisionMessages }) {
  const [messages, setMessages] = useState(initial);
  return <DecisionEmails messages={messages} eventName="UXathon 2027" eventSlug="uxathon-2027" confirmationDeadline="2027-01-08T00:00:00.000Z" disabled={false} onChange={next => { onChange(next); setMessages(next); }} />;
}
const box = () => screen.getByRole("textbox", { name: "Your message (optional)" });
function write(text: string) {
  const root = box();
  root.innerHTML = "<p></p>";
  root.firstElementChild!.textContent = text;
  fireEvent.input(root);
}
const open = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

beforeEach(() => { vi.clearAllMocks(); mocks.send.mockResolvedValue({ ok: true, sentTo: "exec@example.test" }); });
afterEach(cleanup);

it("shows the email's own words around the message", () => {
  render(<Form />);
  expect(screen.getByText("You’re in: UXathon 2027")).toBeTruthy();
  expect(screen.getByText("You’re accepted to UXathon 2027")).toBeTruthy();
  expect(screen.getByText(/by Thu, Jan 7, 2027 at 5:00 PM Pacific time/)).toBeTruthy();
  // The email's button is only drawn.
  expect(screen.queryByRole("button", { name: "Confirm your spot" })).toBeNull();
});

it("keeps each decision's message apart, across tabs", async () => {
  render(<Form />);
  write("Bring a laptop");
  expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_DECISION_MESSAGES, accepted: plainDescription("Bring a laptop") });
  open("Waitlisted");
  expect(box().textContent).toBe("");
  open("Accepted");
  expect(box().textContent).toBe("Bring a laptop");
});

it("swaps the rejection's closing words for the message, and back when cleared", async () => {
  render(<Form />);
  open("Rejected");
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
  write("Come to our next event");
  expect(screen.queryByText(/We know this isn’t the news/)).toBeNull();
  write(" ");
  expect(onChange).toHaveBeenLastCalledWith(EMPTY_DECISION_MESSAGES);
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
});

it("sends a test of the open tab, then waits before another", async () => {
  render(<Form />);
  write("Bring a laptop");
  fireEvent.click(screen.getByRole("button", { name: "Send test to me" }));
  await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Test email sent to exec@example.test"));
  expect(mocks.send).toHaveBeenCalledWith({ kind: "accepted", message: plainDescription("Bring a laptop"), eventName: "UXathon 2027", eventSlug: "uxathon-2027", confirmationDeadline: "2027-01-08T00:00:00.000Z" });
  expect((screen.getByRole("button", { name: "Test sent" }) as HTMLButtonElement).disabled).toBe(true);
});

it("reports a failed test and lets it be retried", async () => {
  mocks.send.mockResolvedValue({ ok: false, error: "No" });
  render(<Form />);
  fireEvent.click(screen.getByRole("button", { name: "Send test to me" }));
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("No"));
  expect((screen.getByRole("button", { name: "Send test to me" }) as HTMLButtonElement).disabled).toBe(false);
});
