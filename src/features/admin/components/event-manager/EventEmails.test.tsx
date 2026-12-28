// @vitest-environment jsdom
import Link from "next/link";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { plainDescription } from "@/lib/event-description";
import type { EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { eventEmailGroups, eventEmailMessages } from "../../lib/event-emails";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const push = vi.hoisted(() => vi.fn());
vi.mock("../../decision-email-actions", () => ({ sendTestDecisionEmailAction: vi.fn() }));
vi.mock("../../event-email-actions", () => ({ saveEventEmailMessageAction: vi.fn(), saveEventReminderScheduleAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("@/components/shared/Hubbo", () => ({ Hubbo: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { EventEmails } = await import("./EventEmails");

const client = { saveMessage: vi.fn(), saveReminder: vi.fn(), sendTest: vi.fn() };
const zero = { sent: 0, waiting: 0, failed: 0 };
const status: EventEmailStatus = {
  received: { sent: 107, waiting: 0, failed: 0 },
  accepted: zero,
  waitlisted: zero,
  rejected: { sent: 10, waiting: 37, failed: 0 },
  offer_reminder: zero,
  registration_confirmed: { sent: 45, waiting: 0, failed: 1 },
  event_reminder: zero,
  refund_issued: zero,
};
const event = {
  status: "active" as const, canceled_at: null, starts_at: "2027-01-15T17:00:00Z", ends_at: "2027-01-15T20:00:00Z",
  requires_application: true, reminder_schedule: "1d", regular_price: 0, member_price: 0, configured_price: 0,
};
const stored = { accepted: plainDescription("Bring a laptop") };

function show(props: Partial<Parameters<typeof EventEmails>[0]> = {}) {
  return render(
    <EventEmails
      eventId="event-1"
      event={{ name: "UXathon 2027", slug: "uxathon-2027", confirmationDeadline: "2027-01-08T00:00:00.000Z" }}
      groups={eventEmailGroups({ event, decisionsReleaseAt: null, status, studentEvents: true, now: new Date("2026-12-28T20:00:00Z") })}
      messages={eventEmailMessages(stored)}
      reminderSchedule="1d"
      notice={null}
      usage="70 of 70"
      locked={false}
      client={client}
      {...props}
    />
  );
}
const row = (name: string) => screen.getByText(name).closest("li")!;
const open = (name: RegExp) => { const button = screen.getByRole("button", { name }); button.focus(); fireEvent.click(button); };
const box = () => screen.getByRole("textbox", { name: "Your message (optional)" });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
function write(text: string) {
  const root = box();
  root.innerHTML = "<p></p>";
  root.firstElementChild!.textContent = text;
  fireEvent.input(root);
}

beforeEach(() => {
  vi.clearAllMocks();
  client.saveMessage.mockResolvedValue({ ok: true });
  client.saveReminder.mockResolvedValue({ ok: true });
  client.sendTest.mockResolvedValue({ ok: true, sentTo: "exec@example.test" });
});
afterEach(cleanup);

it("lists each email with its counts, and opens only the ones with a message", () => {
  show();
  expect(row("Application received").textContent).toContain("107 sent");
  expect(row("Not accepted").textContent).toContain("10 sent, 37 waiting");
  expect(row("Registration confirmed").textContent).toContain("45 sent, 1 failed");
  expect(within(row("Registration confirmed")).getByText("1 failed").className).toContain("text-destructive");
  expect(row("Event reminder").textContent).toContain("Scheduled for Jan 14");
  expect(row("Accepted").textContent).toContain("Custom message");
  expect(row("Waitlisted").textContent).not.toContain("Custom message");
  expect(screen.getAllByRole("button").map((item) => item.textContent!.replace(/When.*/, ""))).toEqual(["Accepted", "Waitlisted", "Not accepted"]);
  expect(screen.queryByText("Refund issued")).toBeNull();
});

it("shows everything and edits nothing once the event is over", () => {
  show({ locked: true, notice: "This event has ended." });
  expect(screen.getByText("This event has ended.")).toBeTruthy();
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.getByRole("combobox", { name: "When reminders go out" }).hasAttribute("disabled")).toBe(true);
});

it("shows the email's own words around the message", () => {
  show();
  open(/^Accepted/);
  expect(screen.getByText("You’re in: UXathon 2027")).toBeTruthy();
  expect(screen.getByText(/by Thu, Jan 7, 2027 at 5:00 PM Pacific time/)).toBeTruthy();
  expect(box().textContent).toBe("Bring a laptop");
  // The email's button is only drawn.
  expect(screen.queryByRole("button", { name: "Confirm your spot" })).toBeNull();
});

it("saves one message with the version it opened, then closes and returns focus", async () => {
  show();
  open(/^Accepted/);
  expect(button("Save").disabled).toBe(true);
  write("Bring a charger");
  await act(async () => { fireEvent.click(button("Save")); });
  expect(client.saveMessage).toHaveBeenCalledExactlyOnceWith({
    eventId: "event-1", email: "accepted", message: plainDescription("Bring a charger"), version: JSON.stringify(stored.accepted),
  });
  expect(toast.success).toHaveBeenCalledWith("Message saved");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Accepted/ })));
});

it("saves a cleared message as none, and swaps the rejection's closing words", async () => {
  show();
  open(/^Not accepted/);
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
  write("Come to our next event");
  expect(screen.queryByText(/We know this isn’t the news/)).toBeNull();
  write(" ");
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
  // Back to what was stored, so there is nothing to save.
  expect(button("Save").disabled).toBe(true);
  fireEvent.click(button("Cancel"));

  open(/^Accepted/);
  write(" ");
  await act(async () => { fireEvent.click(button("Save")); });
  expect(client.saveMessage).toHaveBeenCalledWith(expect.objectContaining({ email: "accepted", message: null }));
});

it("keeps the text when someone else changed the message first, even if the page refreshed behind it", async () => {
  client.saveMessage.mockResolvedValue({ ok: false, error: "Someone else changed this" });
  const view = show();
  open(/^Accepted/);
  write("Mine");
  view.rerender(
    <EventEmails eventId="event-1" event={{ name: "UXathon 2027", slug: "uxathon-2027", confirmationDeadline: null }} groups={[]}
      messages={eventEmailMessages({ accepted: plainDescription("Theirs") })} reminderSchedule="1d" notice={null} usage="" locked={false} client={client} />
  );
  await act(async () => { fireEvent.click(button("Save")); });
  expect(client.saveMessage).toHaveBeenCalledWith(expect.objectContaining({ version: JSON.stringify(stored.accepted) }));
  expect(screen.getByRole("alert").textContent).toBe("Someone else changed this");
  expect(box().textContent).toBe("Mine");
});

it("asks before discarding a message, and not otherwise", async () => {
  show();
  open(/^Accepted/);
  fireEvent.click(button("Cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();

  open(/^Accepted/);
  write("Unsaved");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(await screen.findByText("Discard changes?")).toBeTruthy();
  fireEvent.click(button("Keep editing"));
  await waitFor(() => expect(screen.queryByText("Discard changes?")).toBeNull());
  expect(box().textContent).toBe("Unsaved");
  fireEvent.click(button("Cancel"));
  fireEvent.click(button("Discard changes"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(client.saveMessage).not.toHaveBeenCalled();
});

it("holds back a link while a message is unsaved", async () => {
  render(<Link href="/admin/events">Events</Link>);
  show();
  open(/^Accepted/);
  write("Unsaved");
  fireEvent.click(screen.getByText("Events"));
  fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
  expect(push).toHaveBeenCalledWith("/admin/events");
});

it("sends a test of what is typed, then waits before another, even after reopening", async () => {
  show();
  open(/^Accepted/);
  write("Draft words");
  fireEvent.click(button("Send test to me"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Test email sent to exec@example.test"));
  expect(client.sendTest).toHaveBeenCalledWith({
    kind: "accepted", message: plainDescription("Draft words"), eventName: "UXathon 2027", eventSlug: "uxathon-2027", confirmationDeadline: "2027-01-08T00:00:00.000Z",
  });
  expect(button("Test sent").disabled).toBe(true);
  fireEvent.click(button("Cancel"));
  fireEvent.click(button("Discard changes"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  open(/^Waitlisted/);
  expect(button("Test sent").disabled).toBe(true);
});

it("reports a failed test and lets it be retried", async () => {
  client.sendTest.mockResolvedValue({ ok: false, error: "No" });
  show();
  open(/^Accepted/);
  fireEvent.click(button("Send test to me"));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No"));
  expect(button("Send test to me").disabled).toBe(false);
});

it("saves the reminder choice as it changes, against the one it loaded", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  client.saveReminder.mockResolvedValue({ ok: false, error: "Someone else changed this" });
  show();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "When reminders go out" }), { key: "Enter" });
  await act(async () => { fireEvent.keyDown(await screen.findByRole("option", { name: "2 hours before" }), { key: "Enter" }); });
  expect(client.saveReminder).toHaveBeenCalledExactlyOnceWith({ eventId: "event-1", schedule: "2h", expected: "1d" });
  expect(toast.error).toHaveBeenCalledWith("Someone else changed this");
  // Refused, so it shows what is still stored.
  await waitFor(() => expect(screen.getByRole("combobox", { name: "When reminders go out" }).textContent).toBe("1 day before"));
});
