// @vitest-environment jsdom
import Link from "next/link";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RecordFrame } from "@/components/shared/RecordDrawer";
import { isMessageEmail } from "@/lib/email-messages";
import { plainDescription } from "@/lib/event-description";
import type { EventEmail, EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { eventEmailContext } from "../../lib/event-email-preview";
import { eventEmailMessages, eventEmailRows } from "../../lib/event-emails";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));
let pathname = "";
vi.mock("../../event-email-actions", () => ({ saveEventEmailMessageAction: vi.fn(), saveEventReminderScheduleAction: vi.fn(), saveApplicationReceivedAction: vi.fn(), sendTestEventEmailAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("@/components/shared/Hubbo", () => ({ Hubbo: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({ replace, ...props }: { replace?: boolean } & React.ComponentProps<"a">) => <a data-replace={replace} {...props} />,
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const { EventEmails } = await import("./EventEmails");
const { EventEmailsProvider } = await import("./EventEmailsProvider");
const { EventEmailPanel } = await import("./EventEmailPanel");

const LIST = "/admin/events/event-1/emails";
const client = { saveMessage: vi.fn(), saveReminder: vi.fn(), saveReceived: vi.fn(), sendTest: vi.fn() };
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
  name: "UXathon 2027", slug: "uxathon-2027", configured_slug: null, location_type: "in_person" as const, location_building: "Life Building",
  location_room: "2201", location_address: null, location_address_url: null,
  status: "active" as const, canceled_at: null, starts_at: "2027-01-15T17:00:00Z", ends_at: "2027-01-15T20:00:00Z",
  requires_application: true, reminder_schedule: "1d", regular_price: 0, member_price: 0, configured_price: 0,
};
const stored = { accepted: plainDescription("Bring a laptop") };
const now = new Date("2026-12-28T20:00:00Z");

interface Options {
  event?: Partial<typeof event> & { canceled_at?: string | null };
  received?: boolean;
  messages?: ReturnType<typeof eventEmailMessages>;
  locked?: boolean;
  notice?: string;
}

/** The tab's layout with the open email's route in it, as the URL says. */
function Tab({ event: changes, received = true, messages = eventEmailMessages(stored, {}), locked = false, notice }: Options) {
  const current = { ...event, ...changes };
  const rows = eventEmailRows({ event: current, decisionsReleaseAt: null, applicationReceived: received, status, studentEvents: true, now });
  const row = rows.find(({ email }) => pathname === `${LIST}/${email}`);
  return (
    <EventEmailsProvider eventId="event-1" client={client}>
      <Link href="/admin/events">Events</Link>
      <EventEmails listHref={LIST} rows={rows} messages={messages} notice={notice ?? null} usage="70 of 70" />
      <RecordFrame listHref={LIST} morph={false}>
        {row ? (
          <EventEmailPanel
            key={row.email}
            context={eventEmailContext(current, { confirmation_deadline: "2027-01-08T00:00:00Z", decisions_release_at: null }, now)}
            email={row.email}
            title={row.name}
            message={isMessageEmail(row.email) ? messages[row.email] : null}
            reminderSchedule={current.reminder_schedule as "1d"}
            applicationReceived={received}
            locked={locked}
          />
        ) : null}
      </RecordFrame>
    </EventEmailsProvider>
  );
}

function show(email: EventEmail | null, options: Options = {}) {
  const go = (next: EventEmail | null) => {
    pathname = next ? `${LIST}/${next}` : LIST;
    window.history.replaceState(null, "", pathname);
  };
  go(email);
  const view = render(<Tab {...options} />);
  return {
    /** The URL moves to another email, or back to the list. */
    navigate: (next: EventEmail | null) => { go(next); view.rerender(<Tab {...options} />); },
    refresh: (changes: Options) => view.rerender(<Tab {...options} {...changes} />),
  };
}

const cells = (name: string) => within(screen.getByRole("link", { name }).closest("tr")!).getAllByRole("cell").map((cell) => cell.textContent);
const box = () => screen.getByRole("textbox", { name: "Your message (optional)" });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const save = () => act(async () => { fireEvent.click(button("Save")); });
function write(text: string) {
  const root = box();
  root.innerHTML = "<p></p>";
  root.firstElementChild!.textContent = text;
  fireEvent.input(root);
}
async function chooseReminder(name: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "When to send" }), { key: "Enter" });
  await act(async () => { fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" }); });
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  client.saveMessage.mockResolvedValue({ ok: true });
  client.saveReminder.mockResolvedValue({ ok: true });
  client.saveReceived.mockResolvedValue({ ok: true });
  client.sendTest.mockResolvedValue({ ok: true, sentTo: "exec@example.test" });
});
afterEach(cleanup);

it("lists each email in the order people get them, with links and no controls", () => {
  show(null);
  expect(screen.getAllByRole("columnheader").map((head) => head.textContent)).toEqual(["Email", "When it sends", "Message", "Status"]);
  expect(cells("Application received")).toEqual(["Application received", "When someone applies", "Standard", "107 sent"]);
  expect(cells("Accepted")).toEqual(["Accepted", "When a decision is made", "Custom", "None yet"]);
  expect(cells("Not accepted")[3]).toBe("10 sent, 37 waiting");
  expect(cells("Registration confirmed")[3]).toBe("45 sent, 1 failed");
  expect(screen.getByText("1 failed").className).toContain("text-destructive");
  expect(cells("Event reminder")).toEqual(["Event reminder", "1 day before the event", "Standard", "Scheduled for Jan 14"]);
  const table = within(screen.getByRole("table"));
  expect(table.getAllByRole("link").map((link) => link.getAttribute("href")!.slice(LIST.length + 1))).toEqual([
    "received", "accepted", "waitlisted", "rejected", "offer_reminder", "registration_confirmed", "event_reminder",
  ]);
  for (const role of ["button", "switch", "combobox"]) expect(table.queryByRole(role)).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows what is switched off, without hiding what went out", () => {
  show(null, { received: false, event: { reminder_schedule: "off" } });
  expect(cells("Application received")[3]).toBe("Off, 107 sent");
  expect(cells("Event reminder").slice(1)).toEqual(["Before the event starts", "Standard", "Off"]);
});

it("opens the email in the URL over the list and marks its row", () => {
  show("accepted");
  const dialog = screen.getByRole("dialog", { name: "Accepted email" });
  expect(screen.getByRole("link", { name: "Accepted" }).getAttribute("aria-current")).toBe("page");
  // Another row replaces it, so Back returns to the list.
  expect(screen.getByRole("link", { name: "Waitlisted" }).getAttribute("data-replace")).toBe("true");
  expect(within(dialog).queryByRole("link", { name: "Open as full page" })).toBeNull();
  expect(within(dialog).getByText("You’re in: UXathon 2027")).toBeTruthy();
  expect(within(dialog).getByText(/by Thu, Jan 7, 2027 at 5:00 PM Pacific time/)).toBeTruthy();
  expect(box().textContent).toBe("Bring a laptop");
  // The email's button is only drawn.
  expect(screen.queryByRole("button", { name: "Confirm your spot" })).toBeNull();
});

it("shows everything and edits nothing once the event is over", () => {
  const view = show("received", { locked: true, notice: "This event has ended." });
  expect(screen.getByText("This event has ended.")).toBeTruthy();
  expect(screen.getByText("This event is over, so its emails can’t be changed.")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Send this email" }).hasAttribute("disabled")).toBe(true);
  view.navigate("event_reminder");
  expect(screen.getByRole("combobox", { name: "When to send" }).hasAttribute("disabled")).toBe(true);
  view.navigate("accepted");
  expect(within(screen.getByRole("dialog")).getByText("Bring a laptop")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  for (const name of ["Save", "Send test to me"]) expect(screen.queryByRole("button", { name })).toBeNull();
});

it("previews a refund, which can't be changed", () => {
  show("refund_issued", { event: { regular_price: 15 } });
  const dialog = within(screen.getByRole("dialog", { name: "Refund issued email" }));
  expect(dialog.getByText("This email can’t be changed.")).toBeTruthy();
  expect(dialog.getByText("Hi Maya Chen, we’ve refunded your ticket for UXathon 2027 in full.")).toBeTruthy();
  expect(dialog.getByText("$15.00 CAD")).toBeTruthy();
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(dialog.queryByRole("button", { name: "Save" })).toBeNull();
});

it("saves a message with the version it opened, stays open, and saves again from there", async () => {
  show("accepted");
  expect(button("Save").disabled).toBe(true);
  write("Bring a charger");
  await save();
  expect(client.saveMessage).toHaveBeenCalledExactlyOnceWith({
    eventId: "event-1", email: "accepted", message: plainDescription("Bring a charger"), version: JSON.stringify(stored.accepted),
  });
  expect(client.saveReceived).not.toHaveBeenCalled();
  expect(client.saveReminder).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledWith("Changes saved");
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(button("Save").disabled).toBe(true);

  write(" ");
  await save();
  expect(client.saveMessage).toHaveBeenLastCalledWith(expect.objectContaining({
    message: null, version: JSON.stringify(plainDescription("Bring a charger")),
  }));
});

it("swaps the rejection's closing words for a message", () => {
  show("rejected");
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
  write("Come to our next event");
  expect(screen.queryByText(/We know this isn’t the news/)).toBeNull();
  write(" ");
  expect(screen.getByText(/We know this isn’t the news/)).toBeTruthy();
  // Back to what was stored, so there is nothing to save.
  expect(button("Save").disabled).toBe(true);
});

it("keeps the text when someone else changed the message first, even if the page refreshed behind it", async () => {
  client.saveMessage.mockResolvedValue({ ok: false, error: "Someone else changed this" });
  const view = show("accepted");
  write("Mine");
  view.refresh({ messages: eventEmailMessages({ accepted: plainDescription("Theirs") }, {}) });
  await save();
  expect(client.saveMessage).toHaveBeenCalledWith(expect.objectContaining({ version: JSON.stringify(stored.accepted) }));
  expect(screen.getByRole("alert").textContent).toBe("Someone else changed this");
  expect(box().textContent).toBe("Mine");
});

it("saves the switch with Save, not as it changes", async () => {
  show("received");
  fireEvent.click(screen.getByRole("switch", { name: "Send this email" }));
  expect(client.saveReceived).not.toHaveBeenCalled();
  await save();
  expect(client.saveReceived).toHaveBeenCalledExactlyOnceWith({ eventId: "event-1", enabled: false, expected: true });
  expect(client.saveMessage).not.toHaveBeenCalled();
  expect(button("Save").disabled).toBe(true);
});

it("says what wasn't saved when only the reminder time was, and retries just the message", async () => {
  client.saveMessage.mockRejectedValueOnce(new Error("offline"));
  show("event_reminder");
  await chooseReminder("2 hours before");
  write("Doors at 8:30");
  await save();
  expect(client.saveReminder).toHaveBeenCalledExactlyOnceWith({ eventId: "event-1", schedule: "2h", expected: "1d" });
  expect(screen.getByRole("alert").textContent).toBe("The reminder time was saved, but the message wasn’t. Couldn’t save. Try again.");
  expect(toast.success).not.toHaveBeenCalled();
  expect(box().textContent).toBe("Doors at 8:30");

  await save();
  expect(client.saveReminder).toHaveBeenCalledTimes(1);
  expect(client.saveMessage).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("Changes saved");
});

it("still saves the message when the switch is refused, and says so", async () => {
  client.saveReceived.mockResolvedValue({ ok: false, error: "Someone else changed this." });
  show("received");
  fireEvent.click(screen.getByRole("switch"));
  write("Thanks");
  await save();
  expect(screen.getByRole("alert").textContent).toBe("The message was saved, but the on/off choice wasn’t. Someone else changed this.");
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");

  client.saveMessage.mockResolvedValue({ ok: false, error: "Someone else changed this." });
  write("Thanks again");
  await save();
  expect(screen.getByRole("alert").textContent).toBe("Nothing was saved. Someone else changed this.");
});

it("asks before closing with unsaved changes, and not otherwise", async () => {
  show("received");
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(button("Close panel (Esc)"));
  expect(await screen.findByText("Discard changes?")).toBeTruthy();
  fireEvent.click(button("Keep editing"));
  await waitFor(() => expect(screen.queryByText("Discard changes?")).toBeNull());
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");

  // Back to how it was: nothing to lose.
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(button("Close panel (Esc)"));
  expect(screen.queryByText("Discard changes?")).toBeNull();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(LIST));
});

it("asks before opening another email or leaving the tab with unsaved changes", async () => {
  show("accepted");
  write("Unsaved");
  fireEvent.click(screen.getByRole("link", { name: "Waitlisted" }));
  fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
  expect(router.replace).toHaveBeenCalledWith(`${LIST}/waitlisted`);
  cleanup();

  show("accepted");
  write("Unsaved");
  fireEvent.click(screen.getByText("Events"));
  fireEvent.click(await screen.findByRole("button", { name: "Discard changes" }));
  expect(router.push).toHaveBeenCalledWith("/admin/events");
  expect(client.saveMessage).not.toHaveBeenCalled();
});

it("sends a test of what is on screen, then waits before another across emails and closing", async () => {
  const view = show("event_reminder");
  await chooseReminder("2 hours before");
  write("Draft words");
  fireEvent.click(button("Send test to me"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Test email sent to exec@example.test"));
  expect(client.sendTest).toHaveBeenCalledWith({
    eventId: "event-1", email: "event_reminder", message: plainDescription("Draft words"), reminderSchedule: "2h",
  });
  expect(button("Test sent").disabled).toBe(true);
  view.navigate("waitlisted");
  expect(button("Test sent").disabled).toBe(true);
  view.navigate(null);
  expect(screen.queryByRole("dialog")).toBeNull();
  view.navigate("accepted");
  expect(button("Test sent").disabled).toBe(true);
});

it("reports a failed test and lets it be retried", async () => {
  client.sendTest.mockResolvedValue({ ok: false, error: "No" });
  show("accepted");
  fireEvent.click(button("Send test to me"));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No"));
  expect(button("Send test to me").disabled).toBe(false);
});

it("shows each email's own words, with the details above the message", async () => {
  const view = show("registration_confirmed");
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Hi Maya Chen, your ticket for UXathon 2027 is confirmed. Here are the details.")).toBeTruthy();
  expect(dialog.getByText("Amount paid").compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  view.navigate("event_reminder");
  expect(screen.getByText("See you tomorrow at UXathon 2027", { selector: "span" })).toBeTruthy();
  // The preview follows the choice before it is saved.
  await chooseReminder("1 day and 2 hours before");
  expect(screen.getByText("Your message goes in both reminders.")).toBeTruthy();
  view.navigate("offer_reminder");
  expect(screen.getByText("Each email shows the applicant’s own deadline.")).toBeTruthy();
});
