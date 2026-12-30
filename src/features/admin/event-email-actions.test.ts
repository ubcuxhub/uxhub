import { beforeEach, describe, expect, it, vi } from "vitest";

import { plainDescription } from "@/lib/event-description";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), message: vi.fn(), reminder: vi.fn(), received: vi.fn(), event: vi.fn(), settings: vi.fn(), send: vi.fn(), warn: vi.fn(), revalidate: vi.fn(), error: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/log", () => ({ log: { error: mocks.error, warn: mocks.warn }, errorFields: () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: "service" }));
vi.mock("@/lib/supabase-helpers/event-emails", () => ({ saveEventEmailMessage: mocks.message, saveEventReminderSchedule: mocks.reminder, saveApplicationReceivedEnabled: mocks.received }));
vi.mock("@/lib/supabase-helpers/events", () => ({ fetchEventById: mocks.event }));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({ fetchEventApplicationSettings: mocks.settings }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("@/lib/email/client", () => ({ EmailSendError: class extends Error { code = "daily_quota_exceeded"; }, sendEmail: mocks.send }));

const { saveApplicationReceivedAction, saveEventEmailMessageAction, saveEventReminderScheduleAction, sendTestEventEmailAction } = await import("./event-email-actions");

const eventId = "3f0b8c1e-9d55-4a43-8f43-5f8f2b0a7c11";
const message = plainDescription("Bring a laptop");
const input = { eventId, email: "accepted" as const, message, version: "null" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue({ id: "u1", email: "exec@example.test", first_name: "Sam", last_name: "Lee" });
  mocks.received.mockResolvedValue("saved");
  mocks.send.mockResolvedValue(true);
  mocks.event.mockResolvedValue({
    name: "UXathon 2027", slug: "uxathon-2027", configured_slug: null, starts_at: "2027-01-15T17:00:00Z", ends_at: "2027-01-15T20:00:00Z",
    location_type: "in_person", location_building: "Life Building", location_room: "2201", location_address: null, location_address_url: null,
    regular_price: 15, reminder_schedule: "both",
  });
  mocks.settings.mockResolvedValue({ confirmation_deadline: "2027-01-08T00:00:00Z", decisions_release_at: null });
  mocks.message.mockResolvedValue("saved");
  mocks.reminder.mockResolvedValue("saved");
});

it("saves a message against the version it was loaded with", async () => {
  expect(await saveEventEmailMessageAction({ ...input, version: JSON.stringify(message), message: plainDescription("New") })).toEqual({ ok: true });
  expect(mocks.message).toHaveBeenCalledExactlyOnceWith("service", eventId, "accepted", plainDescription("New"), message);
  expect(mocks.revalidate).toHaveBeenCalledWith(`/admin/events/${eventId}/emails`, "layout");
});

it("saves a blank message as none, which sends the standard email", async () => {
  await saveEventEmailMessageAction({ ...input, message: plainDescription("  ") });
  expect(mocks.message).toHaveBeenCalledWith("service", eventId, "accepted", null, null);
});

it("requires an admin", async () => {
  mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
  await expect(saveEventEmailMessageAction(input)).rejects.toThrow("redirect");
  await expect(saveEventReminderScheduleAction({ eventId, schedule: "off", expected: "1d" })).rejects.toThrow("redirect");
  await expect(saveApplicationReceivedAction({ eventId, enabled: false, expected: true })).rejects.toThrow("redirect");
  await expect(sendTestEventEmailAction({ eventId, email: "accepted", message })).rejects.toThrow("redirect");
  for (const write of [mocks.message, mocks.reminder, mocks.received, mocks.send]) expect(write).not.toHaveBeenCalled();
});

it("refuses bad input without writing", async () => {
  const long = plainDescription("x".repeat(1001));
  for (const bad of [{ eventId: "x" }, { eventId: null }, { email: "refund_issued" }, { message: "x" }, { message: long }, { version: "{" }, { version: undefined }]) {
    expect(await saveEventEmailMessageAction({ ...input, ...bad } as unknown as typeof input)).toMatchObject({ ok: false });
  }
  for (const bad of [{ schedule: "weekly" }, { expected: null }, { eventId: "x" }]) {
    expect(await saveEventReminderScheduleAction({ eventId, schedule: "off", expected: "1d", ...bad } as never)).toMatchObject({ ok: false });
  }
  expect(mocks.message).not.toHaveBeenCalled();
  expect(mocks.reminder).not.toHaveBeenCalled();
});

it("explains a conflict and a finished event, and hides an unexpected error", async () => {
  mocks.message.mockResolvedValueOnce("conflict");
  expect(await saveEventEmailMessageAction(input)).toMatchObject({ ok: false, error: expect.stringMatching(/Someone else changed this/) });
  mocks.reminder.mockResolvedValueOnce("locked");
  expect(await saveEventReminderScheduleAction({ eventId, schedule: "off", expected: "1d" })).toMatchObject({ ok: false, error: expect.stringMatching(/over/) });
  mocks.message.mockRejectedValueOnce(new Error("secret row"));
  expect(await saveEventEmailMessageAction(input)).toEqual({ ok: false, error: "Couldn’t save. Try again." });
  expect(mocks.error).toHaveBeenCalledOnce();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("switches Application received against the value it loaded", async () => {
  expect(await saveApplicationReceivedAction({ eventId, enabled: false, expected: true })).toEqual({ ok: true });
  expect(mocks.received).toHaveBeenCalledExactlyOnceWith("service", eventId, false, true);
  mocks.received.mockClear();
  for (const bad of [{ enabled: "no" }, { expected: null }, { eventId: "x" }]) {
    expect(await saveApplicationReceivedAction({ eventId, enabled: false, expected: true, ...bad } as never)).toMatchObject({ ok: false });
  }
  expect(mocks.received).not.toHaveBeenCalled();
});

describe("a test email", () => {
  it.each([
    ["received", "We received your application to UXathon 2027", "/portal/events/uxathon-2027/apply"],
    ["accepted", "You’re in: UXathon 2027", "Thu, Jan 7, 2027 at 5:00 PM Pacific time"],
    ["offer_reminder", "Reminder: confirm your spot at UXathon 2027", "Thu, Jan 7, 2027 at 5:00 PM Pacific time"],
    ["registration_confirmed", "You’re registered for UXathon 2027", "$15.00"],
    ["event_reminder", "See you tomorrow at UXathon 2027", "Life Building 2201"],
  ] as const)("sends %s as typed to the signed-in exec only", async (email, subject, detail) => {
    // An address in the input is ignored.
    expect(await sendTestEventEmailAction({ eventId, email, message, to: "else@example.test" } as never)).toEqual({ ok: true, sentTo: "exec@example.test" });
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith({ to: "exec@example.test", subject: `[Test] ${subject}`, html: expect.stringContaining("Bring a laptop") });
    const { html } = mocks.send.mock.calls[0][0];
    expect(html).toContain("Hi Sam");
    expect(html).toContain(detail);
  });

  it("tests the reminder choice on screen, saved or not", async () => {
    await sendTestEventEmailAction({ eventId, email: "event_reminder", message, reminderSchedule: "2h" });
    expect(mocks.send.mock.calls[0][0].subject).not.toContain("tomorrow");
  });

  it("refuses bad input and an event that is gone without sending", async () => {
    for (const bad of [{ email: "refund_issued" }, { message: "x" }, { eventId: "x" }, { reminderSchedule: "weekly" }, { message: plainDescription("x".repeat(1001)) }]) {
      expect(await sendTestEventEmailAction({ eventId, email: "accepted", message, ...bad } as never)).toMatchObject({ ok: false });
    }
    mocks.event.mockResolvedValue(null);
    expect(await sendTestEventEmailAction({ eventId, email: "accepted", message })).toMatchObject({ ok: false });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("says so when email isn't set up or the send fails", async () => {
    const input = { eventId, email: "accepted" as const, message };
    mocks.send.mockResolvedValueOnce(false);
    expect(await sendTestEventEmailAction(input)).toEqual({ ok: false, error: "Email isn’t set up in this environment." });
    mocks.send.mockRejectedValueOnce(new Error("exec@example.test"));
    expect(await sendTestEventEmailAction(input)).toMatchObject({ ok: false });
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain("exec@example.test");
  });
});
