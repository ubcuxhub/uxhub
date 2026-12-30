// @vitest-environment jsdom
import Link from "next/link";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RecordFrame } from "@/components/shared/RecordDrawer";
import { plainDescription } from "@/lib/event-description";
import type { EventEmail, EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { EventReminderChoice } from "@/lib/supabase-helpers/event-reminders";
import { eventEmailContext } from "../../lib/event-email-preview";
import { eventEmailRows, eventEmailSettings, eventEmailVersion } from "../../lib/event-emails";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));
let pathname = "";
vi.mock("../../event-email-actions", () => ({ saveEventEmailAction: vi.fn(), sendTestEventEmailAction: vi.fn() }));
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
const client = { save: vi.fn(), sendTest: vi.fn() };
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
  requires_application: true, regular_price: 0, member_price: 0, configured_price: 0,
};
const stored = { accepted: plainDescription("Bring a laptop") };
const now = new Date("2026-12-28T20:00:00Z");

interface Options {
  event?: Partial<typeof event> & { canceled_at?: string | null };
  off?: string[];
  reminder?: Partial<EventReminderChoice>;
  messages?: Record<string, unknown>;
  capWarning?: string;
  locked?: boolean;
  notice?: string;
}

/** The tab's layout with the open email's route in it, as the URL says. */
function Tab({ event: changes, off = [], reminder, messages = stored, capWarning, locked = false, notice }: Options) {
  const current = { ...event, ...changes };
  const settings = eventEmailSettings(messages, { messages: {}, switched_off: off }, { enabled: true, times: ["1d"], since: {}, ...reminder });
  const rows = eventEmailRows({ event: current, decisionsReleaseAt: null, settings, status, studentEvents: true, now });
  const row = rows.find(({ email }) => pathname === `${LIST}/${email}`);
  return (
    <EventEmailsProvider eventId="event-1" client={client}>
      <Link href="/admin/events">Events</Link>
      <EventEmails listHref={LIST} rows={rows} settings={settings} notice={notice ?? null} usage="70 of 70" />
      <RecordFrame listHref={LIST} morph={false}>
        {row ? (
          <EventEmailPanel
            key={row.email}
            context={eventEmailContext(current, { confirmation_deadline: "2027-01-08T00:00:00Z", decisions_release_at: null }, now)}
            email={row.email}
            title={row.name}
            setting={settings[row.email]}
            capWarning={capWarning ?? null}
            now={now.getTime()}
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
const time = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`^${name}`) }) as HTMLInputElement;
const toggle = () => screen.getByRole("switch", { name: "Send this email" });

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  client.save.mockResolvedValue({ ok: true });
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
  show(null, { off: ["received"], reminder: { enabled: false } });
  expect(cells("Application received")[3]).toBe("Off, 107 sent");
  expect(cells("Event reminder").slice(1)).toEqual(["Before the event", "Standard", "Off"]);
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
  expect(time("1 day before").disabled).toBe(true);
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
  expect(client.save).toHaveBeenCalledExactlyOnceWith({
    eventId: "event-1", email: "accepted", enabled: true, message: plainDescription("Bring a charger"), version: eventEmailVersion(true, stored.accepted),
  });
  expect(toast.success).toHaveBeenCalledWith("Changes saved");
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(button("Save").disabled).toBe(true);

  write(" ");
  await save();
  expect(client.save).toHaveBeenLastCalledWith(expect.objectContaining({
    message: null, version: eventEmailVersion(true, plainDescription("Bring a charger")),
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
  client.save.mockResolvedValue({ ok: false, error: "Someone else changed this" });
  const view = show("accepted");
  write("Mine");
  view.refresh({ messages: { accepted: plainDescription("Theirs") } });
  await save();
  expect(client.save).toHaveBeenCalledWith(expect.objectContaining({ version: eventEmailVersion(true, stored.accepted) }));
  expect(screen.getByRole("alert").textContent).toBe("Someone else changed this");
  expect(box().textContent).toBe("Mine");
});

it("saves the switch with Save, not as it changes, and says what off does", async () => {
  show("waitlisted");
  expect(screen.getByText("Turning it off also stops any still waiting to go out.")).toBeTruthy();
  fireEvent.click(toggle());
  expect(screen.getByText(/won’t send the ones missed/)).toBeTruthy();
  expect(client.save).not.toHaveBeenCalled();
  await save();
  expect(client.save).toHaveBeenCalledExactlyOnceWith({
    eventId: "event-1", email: "waitlisted", enabled: false, message: null, version: eventEmailVersion(true, null),
  });
  expect(button("Save").disabled).toBe(true);
});

it.each([
  ["accepted", "Always on, because offers expire."],
  ["registration_confirmed", "Always on, because it’s their receipt."],
  ["refund_issued", "Always on, because it’s their record of the refund."],
] as const)("mutes the switch of %s and says why", (email, reason) => {
  show(email, { event: { regular_price: 15 } });
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(toggle().hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(reason).id).toBe(toggle().getAttribute("aria-describedby"));
});

it("saves the reminder's switch, times and message in one call, and keeps them all when it fails", async () => {
  client.save.mockRejectedValueOnce(new Error("offline"));
  show("event_reminder");
  fireEvent.click(time("2 hours before"));
  fireEvent.click(time("1 week before"));
  write("Doors at 8:30");
  await save();
  const saved = { eventId: "event-1", email: "event_reminder", enabled: true, times: ["1w", "1d", "2h"], message: plainDescription("Doors at 8:30"), version: eventEmailVersion(true, null, ["1d"]) };
  expect(client.save).toHaveBeenCalledExactlyOnceWith(saved);
  expect(screen.getByRole("alert").textContent).toBe("Couldn’t save. Try again.");
  expect(toast.success).not.toHaveBeenCalled();
  expect(box().textContent).toBe("Doors at 8:30");
  expect(time("1 week before").checked).toBe(true);

  await save();
  expect(client.save).toHaveBeenLastCalledWith(saved);
  expect(screen.queryByRole("alert")).toBeNull();
  // The next save starts from this one.
  fireEvent.click(time("2 hours before"));
  await save();
  expect(client.save).toHaveBeenLastCalledWith(expect.objectContaining({
    times: ["1w", "1d"], version: eventEmailVersion(true, plainDescription("Doors at 8:30"), ["1w", "1d", "2h"]),
  }));
});

it("needs a reminder time while on, and hides them while off without forgetting", async () => {
  show("event_reminder", { reminder: { enabled: false } });
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(toggle());
  expect(time("1 day before").checked).toBe(true);
  fireEvent.click(time("1 day before"));
  expect(screen.getByText("Choose at least one.")).toBeTruthy();
  expect(button("Save").disabled).toBe(true);
  fireEvent.click(time("3 days before"));
  fireEvent.click(toggle());
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(toggle());
  expect(time("3 days before").checked).toBe(true);
});

it("marks only the times that passed before they were chosen", async () => {
  const soon = { starts_at: "2026-12-31T19:00:00Z", ends_at: "2026-12-31T22:00:00Z" };
  show("event_reminder", { event: soon, reminder: { times: ["1w", "3d"], since: { "3d": "2026-12-28T19:30:00Z" } } });
  // On since before its send time, so it went out.
  expect(time("1 week before").labels![0].textContent).toBe("1 week before");
  expect(time("3 days before").labels![0].textContent).toBe("3 days beforeAlready passed");
  expect(time("1 day before").labels![0].textContent).toBe("1 day before");
  // Ticked again now, it is too late.
  fireEvent.click(time("1 week before"));
  expect(time("1 week before").labels![0].textContent).toBe("1 week beforeAlready passed");
});

it("warns about the daily cap only while reminders are on", () => {
  show("event_reminder", { capWarning: "Too many people" });
  expect(screen.getByText("Too many people")).toBeTruthy();
  fireEvent.click(toggle());
  expect(screen.queryByText("Too many people")).toBeNull();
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
  expect(client.save).not.toHaveBeenCalled();
});

it("sends a test of what is on screen, then waits before another across emails and closing", async () => {
  const view = show("event_reminder");
  fireEvent.click(time("1 day before"));
  fireEvent.click(time("2 hours before"));
  write("Draft words");
  fireEvent.click(button("Send test to me"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Test email sent to exec@example.test"));
  expect(client.sendTest).toHaveBeenCalledWith({
    eventId: "event-1", email: "event_reminder", message: plainDescription("Draft words"), reminder: "2h",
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
  fireEvent.click(time("1 week before"));
  expect(screen.getByText("Coming up on Friday, January 15: UXathon 2027", { selector: "span" })).toBeTruthy();
  expect(screen.getByText("This is the 1 week reminder. Your message goes in all of them.")).toBeTruthy();
  view.navigate("offer_reminder");
  expect(screen.getByText("Each email shows the applicant’s own deadline.")).toBeTruthy();
});
