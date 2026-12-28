import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  complete: vi.fn(),
  release: vi.fn(),
  render: vi.fn(),
  send: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

// Off, as in production before launch: memberships sell regardless.
vi.mock("@/lib/flags", () => ({ FLAGS: { studentEvents: false } }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/supabase-helpers/purchases", () => ({
  MAX_REFUND_EMAIL_ATTEMPTS: 5,
  claimRefundEmails: mocks.claim,
  completeRefundEmail: mocks.complete,
  releaseRefundEmails: mocks.release,
}));
vi.mock("@/features/payments/refund-email", () => ({ renderRefundEmail: mocks.render }));
vi.mock("@/lib/email/client", () => {
  class EmailSendError extends Error {
    constructor(readonly code: string, message: string) {
      super(message);
    }
  }
  return { EmailSendError, sendEmail: mocks.send };
});
vi.mock("@/lib/log", () => ({
  log: { info: mocks.info, warn: mocks.warn, error: mocks.error },
  errorFields: () => ({ code: "08006" }),
}));
vi.mock("@sentry/nextjs", () => ({ flush: vi.fn() }));

const { POST } = await import("./route");
const { EmailSendError } = await import("@/lib/email/client");

const NOW = new Date("2026-11-20T20:00:00Z");
const NOW_SECONDS = String(Math.floor(NOW.getTime() / 1000));

function request({ secret = "test-secret", timestamp = NOW_SECONDS, purpose = "refund-emails" } = {}) {
  return new Request("https://www.ubcuxhub.ca/api/internal/refund-emails", {
    method: "POST",
    headers: {
      "x-refund-emails-timestamp": timestamp,
      "x-refund-emails-signature": createHmac("sha256", secret).update(`${purpose}:${timestamp}`).digest("hex"),
    },
  });
}

const claim = (n: number, attempts = 1) => ({
  squareRefundId: `refund-${n}`,
  purchaseId: `purchase-${n}`,
  amountCents: 500,
  currency: "CAD",
  attempts,
  email: `buyer-${n}@example.test`,
});

async function run() {
  const pending = POST(request());
  await vi.runAllTimersAsync();
  return (await pending).json();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APPLICATION_EMAILS_SECRET", "test-secret");
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  mocks.claim.mockResolvedValue([]);
  mocks.complete.mockResolvedValue(1);
  mocks.release.mockImplementation(async (_db, ids: string[]) => ids.length);
  mocks.render.mockResolvedValue({ subject: "Refund", html: "<p>Refund</p>", to: "buyer@example.test" });
  mocks.send.mockResolvedValue(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("authentication", () => {
  it.each([
    ["the wrong secret", { secret: "wrong" }],
    ["another job's signature", { purpose: "application-emails" }],
    ["a stale timestamp", { timestamp: String(Number(NOW_SECONDS) - 301) }],
  ])("rejects %s", async (_name, options) => {
    expect((await POST(request(options))).status).toBe(401);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("rejects an unsigned request, and any without a configured secret", async () => {
    expect((await POST(new Request("https://www.ubcuxhub.ca", { method: "POST" }))).status).toBe(401);
    vi.stubEnv("APPLICATION_EMAILS_SECRET", "");
    expect((await POST(request())).status).toBe(401);
    expect(mocks.claim).not.toHaveBeenCalled();
  });
});

describe("sending", () => {
  it("sends and records each refund email while student events are off, logging ids only", async () => {
    mocks.claim.mockResolvedValue([claim(1), claim(2)]);

    expect(await run()).toEqual({ claimed: 2, sent: 2, failed: 0, released: 0 });
    expect(mocks.send.mock.calls.map(([email]) => email.to)).toEqual(["buyer-1@example.test", "buyer-2@example.test"]);
    expect(mocks.render).toHaveBeenCalledWith(
      {},
      "purchase-1",
      expect.objectContaining({ amountCents: 500, currency: "CAD" }),
      "https://www.ubcuxhub.ca",
    );
    expect(mocks.complete).toHaveBeenCalledWith({}, "refund-1", true);
    expect(mocks.info).toHaveBeenCalledWith("payment.refund_email_retry_sent", { purchaseId: "purchase-1", squareRefundId: "refund-1" });
    expect(JSON.stringify(mocks.info.mock.calls)).not.toContain("@example.test");
  });

  it.each(["daily_quota_exceeded", "rate_limit_exceeded"])("stops on %s and hands back the rest uncounted", async (code) => {
    mocks.claim.mockResolvedValue([claim(1), claim(2), claim(3)]);
    mocks.send.mockResolvedValueOnce(true).mockRejectedValueOnce(new EmailSendError(code, "Stop"));

    expect(await run()).toEqual({ claimed: 3, sent: 1, failed: 0, released: 2, stopped: code });
    expect(mocks.release).toHaveBeenCalledWith({}, ["refund-2", "refund-3"]);
    expect(mocks.complete).toHaveBeenCalledTimes(1);
  });

  it("records a refused or unrenderable email, and reports one out of attempts", async () => {
    mocks.claim.mockResolvedValue([claim(1), claim(2, 5)]);
    mocks.send.mockRejectedValueOnce(new EmailSendError("validation_error", "Bad address a@b"));
    mocks.render.mockResolvedValueOnce({ subject: "Refund", html: "" }).mockResolvedValueOnce(null);
    mocks.complete.mockResolvedValueOnce(1).mockResolvedValueOnce(5);

    expect(await run()).toEqual({ claimed: 2, sent: 0, failed: 2, released: 0 });
    expect(mocks.complete).toHaveBeenCalledWith({}, "refund-1", false);
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith("payment.refund_email_retry_abandoned", {
      purchaseId: "purchase-2",
      squareRefundId: "refund-2",
      code: "SEND_FAILED",
    });
  });
});
