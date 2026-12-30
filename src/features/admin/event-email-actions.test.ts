import { beforeEach, describe, expect, it, vi } from "vitest";

import { plainDescription } from "@/lib/event-description";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), save: vi.fn(), event: vi.fn(), settings: vi.fn(), send: vi.fn(), warn: vi.fn(), revalidate: vi.fn(), error: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/log", () => ({ log: { error: mocks.error, warn: mocks.warn }, errorFields: () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: "service" }));
vi.mock("@/lib/supabase-helpers/event-emails", async (original) => ({ ...(await original<object>()), saveEventEmail: mocks.save }));
vi.mock("@/lib/supabase-helpers/events", () => ({ fetchEventById: mocks.event }));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({ fetchEventApplicationSettings: mocks.settings }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("@/lib/email/client", () => ({ EmailSendError: class extends Error { code = "daily_quota_exceeded"; }, sendEmail: mocks.send }));

const { saveEventEmailAction, sendTestEventEmailAction } = await import("./event-email-actions");

const eventId = "3f0b8c1e-9d55-4a43-8f43-5f8f2b0a7c11";
const message = plainDescription("Bring a laptop");
const loaded = { enabled: true, message: null };
const input = { eventId, email: "accepted" as const, enabled: true, message, version: JSON.stringify(loaded) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue({ id: "u1", email: "exec@example.test", first_name: "Sam", last_name: "Lee" });
  mocks.send.mockResolvedValue(true);
  mocks.event.mockResolvedValue({
    name: "UXathon 2027", slug: "uxathon-2027", configured_slug: null, starts_at: "2027-01-15T17:00:00Z", ends_at: "2027-01-15T20:00:00Z",
    location_type: "in_person", location_building: "Life Building", location_room: "2201", location_address: null, location_address_url: null,
    regular_price: 15,
  });
  mocks.settings.mockResolvedValue({ confirmation_deadline: "2027-01-08T00:00:00Z", decisions_release_at: null });
  mocks.save.mockResolvedValue("saved");
});

it("saves the switch, times and message together, against the version it loaded", async () => {
  const change = { email: "event_reminder" as const, enabled: true, times: ["1w" as const, "2h" as const] };
  expect(await saveEventEmailAction({ ...input, ...change })).toEqual({ ok: true });
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith("service", eventId, "event_reminder", { enabled: true, times: ["1w", "2h"], message }, loaded);
  expect(mocks.revalidate).toHaveBeenCalledWith(`/admin/events/${eventId}/emails`, "layout");
});

it("saves a blank message as none, which sends the standard email", async () => {
  await saveEventEmailAction({ ...input, message: plainDescription("  ") });
  expect(mocks.save).toHaveBeenCalledWith("service", eventId, "accepted", { enabled: true, times: [], message: null }, loaded);
});

it("requires an admin", async () => {
  mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
  await expect(saveEventEmailAction(input)).rejects.toThrow("redirect");
  await expect(sendTestEventEmailAction({ eventId, email: "accepted", message })).rejects.toThrow("redirect");
  for (const write of [mocks.save, mocks.send]) expect(write).not.toHaveBeenCalled();
});

it("refuses bad input without writing", async () => {
  const long = plainDescription("x".repeat(1001));
  for (const bad of [
    { eventId: "x" }, { eventId: null }, { email: "refund_issued" }, { message: "x" }, { message: long }, { version: "{" }, { version: undefined },
    { enabled: "no" }, { enabled: undefined }, { times: ["5d"] }, { times: "1d" },
  ]) {
    expect(await saveEventEmailAction({ ...input, ...bad } as unknown as typeof input)).toMatchObject({ ok: false });
  }
  expect(mocks.save).not.toHaveBeenCalled();
});

it("refuses to turn off an always-on email, and a reminder with no time", async () => {
  for (const email of ["accepted", "registration_confirmed"] as const) {
    expect(await saveEventEmailAction({ ...input, email, enabled: false })).toEqual({ ok: false, error: "This email is always on." });
  }
  const reminder = { ...input, email: "event_reminder" as const, times: [] };
  expect(await saveEventEmailAction(reminder)).toEqual({ ok: false, error: "Choose at least one reminder time." });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(await saveEventEmailAction({ ...reminder, enabled: false })).toEqual({ ok: true });
  for (const email of ["received", "waitlisted", "rejected", "offer_reminder"] as const) {
    expect(await saveEventEmailAction({ ...input, email, enabled: false })).toEqual({ ok: true });
  }
});

it("explains a conflict and a finished event, and hides an unexpected error", async () => {
  mocks.save.mockResolvedValueOnce("conflict");
  expect(await saveEventEmailAction(input)).toMatchObject({ ok: false, error: expect.stringMatching(/Someone else changed this.*nothing was saved/) });
  mocks.save.mockResolvedValueOnce("locked");
  expect(await saveEventEmailAction(input)).toMatchObject({ ok: false, error: expect.stringMatching(/over/) });
  mocks.save.mockRejectedValueOnce(new Error("secret row"));
  expect(await saveEventEmailAction(input)).toEqual({ ok: false, error: "Couldn’t save. Try again." });
  expect(mocks.error).toHaveBeenCalledOnce();
  expect(mocks.revalidate).not.toHaveBeenCalled();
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

  it("tests the reminder on screen", async () => {
    await sendTestEventEmailAction({ eventId, email: "event_reminder", message, reminder: "2h" });
    expect(mocks.send.mock.calls[0][0].subject).not.toContain("tomorrow");
  });

  it("refuses bad input and an event that is gone without sending", async () => {
    for (const bad of [{ email: "refund_issued" }, { message: "x" }, { eventId: "x" }, { reminder: "weekly" }, { message: plainDescription("x".repeat(1001)) }]) {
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
