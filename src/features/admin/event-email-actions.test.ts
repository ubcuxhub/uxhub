import { beforeEach, expect, it, vi } from "vitest";

import { plainDescription } from "@/lib/event-description";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), message: vi.fn(), reminder: vi.fn(), revalidate: vi.fn(), error: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/log", () => ({ log: { error: mocks.error }, errorFields: () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: "service" }));
vi.mock("@/lib/supabase-helpers/event-emails", () => ({ saveEventDecisionMessage: mocks.message, saveEventReminderSchedule: mocks.reminder }));

const { saveEventEmailMessageAction, saveEventReminderScheduleAction } = await import("./event-email-actions");

const eventId = "3f0b8c1e-9d55-4a43-8f43-5f8f2b0a7c11";
const message = plainDescription("Bring a laptop");
const input = { eventId, email: "accepted" as const, message, version: "null" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue({ id: "u1" });
  mocks.message.mockResolvedValue("saved");
  mocks.reminder.mockResolvedValue("saved");
});

it("saves a message against the version it was loaded with", async () => {
  expect(await saveEventEmailMessageAction({ ...input, version: JSON.stringify(message), message: plainDescription("New") })).toEqual({ ok: true });
  expect(mocks.message).toHaveBeenCalledExactlyOnceWith("service", eventId, "accepted", plainDescription("New"), message);
  expect(mocks.revalidate).toHaveBeenCalledWith(`/admin/events/${eventId}/emails`);
});

it("saves a blank message as none, which sends the standard email", async () => {
  await saveEventEmailMessageAction({ ...input, message: plainDescription("  ") });
  expect(mocks.message).toHaveBeenCalledWith("service", eventId, "accepted", null, null);
});

it("requires an admin", async () => {
  mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
  await expect(saveEventEmailMessageAction(input)).rejects.toThrow("redirect");
  await expect(saveEventReminderScheduleAction({ eventId, schedule: "off", expected: "1d" })).rejects.toThrow("redirect");
  expect(mocks.message).not.toHaveBeenCalled();
  expect(mocks.reminder).not.toHaveBeenCalled();
});

it("refuses bad input without writing", async () => {
  const long = plainDescription("x".repeat(1001));
  for (const bad of [{ eventId: "x" }, { eventId: null }, { email: "offer_reminder" }, { message: "x" }, { message: long }, { version: "{" }, { version: undefined }]) {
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
