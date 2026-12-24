import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "u1", email: "exec@example.test", first_name: "Sam" }, requireAdmin: vi.fn(), send: vi.fn(), warn: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/log", () => ({ log: { warn: mocks.warn }, errorFields: () => ({}) }));
vi.mock("@/lib/email/client", () => ({ EmailSendError: class extends Error { code = "daily_quota_exceeded"; }, sendEmail: mocks.send }));

const { sendTestDecisionEmailAction } = await import("./decision-email-actions");
const { EmailSendError } = await import("@/lib/email/client");

const input = {
  kind: "accepted" as const,
  message: [{ type: "paragraph" as const, spans: [{ text: "Bring a laptop" }] }],
  eventName: "UXathon 2027",
  eventSlug: "uxathon-2027",
  confirmationDeadline: "2027-01-08T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdmin.mockResolvedValue(mocks.user);
  mocks.send.mockResolvedValue(true);
});

it("sends the email as typed to the signed-in exec only", async () => {
  // An address in the input is ignored.
  expect(await sendTestDecisionEmailAction({ ...input, to: "else@example.test" } as typeof input)).toEqual({ ok: true, sentTo: "exec@example.test" });
  expect(mocks.send).toHaveBeenCalledOnce();
  const { to, subject, html } = mocks.send.mock.calls[0][0];
  expect(to).toBe("exec@example.test");
  expect(subject).toBe("[Test] You’re in: UXathon 2027");
  expect(html).toContain("Hi Sam, congratulations!");
  expect(html).toContain("Bring a laptop");
  expect(html).toContain("Thu, Jan 7, 2027 at 5:00 PM Pacific time");
  expect(html).toContain("/portal/events/uxathon-2027");
});

it("requires an admin", async () => {
  mocks.requireAdmin.mockRejectedValue(new Error("redirect"));
  await expect(sendTestDecisionEmailAction(input)).rejects.toThrow("redirect");
  expect(mocks.send).not.toHaveBeenCalled();
});

it("refuses a bad kind, message, deadline or length without sending", async () => {
  const long = [{ type: "paragraph" as const, spans: [{ text: "x".repeat(1001) }] }];
  for (const bad of [{ kind: "offer_reminder" }, { message: "x" }, { confirmationDeadline: "soon" }, { message: long }]) {
    expect(await sendTestDecisionEmailAction({ ...input, ...bad } as typeof input)).toMatchObject({ ok: false });
  }
  expect(mocks.send).not.toHaveBeenCalled();
});

it("says so when email isn't set up or the send fails", async () => {
  mocks.send.mockResolvedValueOnce(false);
  expect(await sendTestDecisionEmailAction(input)).toEqual({ ok: false, error: "Email isn’t set up in this environment." });
  mocks.send.mockRejectedValueOnce(new EmailSendError("daily_quota_exceeded", "exec@example.test"));
  expect(await sendTestDecisionEmailAction(input)).toMatchObject({ ok: false });
  expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain("exec@example.test");
});
