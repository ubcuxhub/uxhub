/**
 * The refund email retry job's route against the local database: which emails
 * it claims, and how each outcome is recorded. Only sending is mocked. The
 * claim is narrowed to the test's own refunds. The webhook's own claim is in
 * refund-email.integration.test.ts, the job's signing in
 * supabase/tests/refund-emails.sql.
 */
import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  claimPurchaseRefundEmail,
  claimRefundEmails,
} from "@/lib/supabase-helpers/purchases";
import { TABLES } from "@/lib/supabase-helpers/tables";
import type { Database } from "@/lib/supabase/database.types";
import { clientAs, createIntegrationClient, withFixtures, type Fixtures } from "@/test/integration";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/flags", () => ({ FLAGS: { studentEvents: false } }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), flush: vi.fn() }));

const mocks = vi.hoisted(() => {
  class EmailSendError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return { sendEmail: vi.fn(), EmailSendError, refundIds: [] as string[] };
});
vi.mock("@/lib/email/client", () => ({ sendEmail: mocks.sendEmail, EmailSendError: mocks.EmailSendError }));
vi.mock("@/lib/supabase/admin", async () => {
  const { createIntegrationClient: create } = await import("@/test/integration");
  return { supabaseAdmin: create() };
});
vi.mock("@/lib/supabase-helpers/purchases", async (original) => {
  const actual = await original<typeof import("@/lib/supabase-helpers/purchases")>();
  return {
    ...actual,
    claimRefundEmails: (db: Parameters<typeof actual.claimRefundEmails>[0], limit: number) =>
      actual.claimRefundEmails(db, limit, mocks.refundIds),
  };
});

const { POST } = await import("@/app/api/internal/refund-emails/route");
const { sendRefundIssuedEmail } = await import("./refund-email");

const db = createIntegrationClient();
const SECRET = "integration-secret";

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

beforeEach(() => {
  vi.stubEnv("APPLICATION_EMAILS_SECRET", SECRET);
  mocks.sendEmail.mockReset();
  mocks.sendEmail.mockResolvedValue(true);
  mocks.refundIds = [];
});
afterEach(() => vi.unstubAllEnvs());

async function run() {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await POST(
    new Request("https://www.ubcuxhub.ca/api/internal/refund-emails", {
      method: "POST",
      headers: {
        "x-refund-emails-timestamp": timestamp,
        "x-refund-emails-signature": createHmac("sha256", SECRET)
          .update(`refund-emails:${timestamp}`)
          .digest("hex"),
      },
    })
  );
  expect(response.status).toBe(200);
  return response.json();
}

type RefundInsert = Database["public"]["Tables"]["purchase_refund_emails"]["Insert"];
type RefundUpdate = Database["public"]["Tables"]["purchase_refund_emails"]["Update"];

/** A refunded membership whose email the webhook tracked an hour ago. */
let tiers = 0;
async function trackedRefund(fixtures: Fixtures, values: Partial<RefundInsert> = {}) {
  tiers += 1;
  const tier = await fixtures.createMembershipType({
    name: `Refund tier ${fixtures.tag} ${tiers}`,
    slug: `integration-refund-${fixtures.tag}-${tiers}`,
  });
  const buyer = await fixtures.createUser();
  const purchase = await db
    .from(TABLES.purchases)
    .insert({
      user_id: buyer.id,
      kind: "membership",
      membership_type_id: tier.id,
      status: "completed",
      amount_cents: 2000,
      currency: "CAD",
      idempotency_key: `it-${randomUUID()}`,
      refunded_cents: 500,
      refunded_at: ago(hour),
    })
    .select("id")
    .single();
  if (purchase.error) throw purchase.error;
  const refund = { id: `it-refund-${randomUUID()}`, amountCents: 500, currency: "CAD" };
  const { error } = await db.from(TABLES.purchaseRefundEmails).insert({
    square_refund_id: refund.id,
    purchase_id: purchase.data.id,
    amount_cents: refund.amountCents,
    currency: refund.currency,
    created_at: ago(hour),
    ...values,
  });
  if (error) throw error;
  mocks.refundIds.push(refund.id);
  return { buyer, tier, purchaseId: purchase.data.id, refund };
}

async function row(refundId: string) {
  const { data, error } = await db
    .from(TABLES.purchaseRefundEmails)
    .select("*")
    .eq("square_refund_id", refundId)
    .single();
  if (error) throw error;
  return data;
}

async function update(refundId: string, values: RefundUpdate) {
  const { error } = await db.from(TABLES.purchaseRefundEmails).update(values).eq("square_refund_id", refundId);
  if (error) throw error;
}

const webhookClaim = ({ refund, purchaseId }: Awaited<ReturnType<typeof trackedRefund>>) =>
  claimPurchaseRefundEmail(db, {
    squareRefundId: refund.id,
    purchaseId,
    amountCents: refund.amountCents,
    currency: refund.currency,
  });

describe("the refund email retry job", () => {
  it("sends one that never went out, once, in the webhook's words, with student events off", () =>
    withFixtures(async (fixtures) => {
      const { buyer, tier, purchaseId, refund } = await trackedRefund(fixtures);
      const origin = "https://www.ubcuxhub.ca";

      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendRefundIssuedEmail(db, purchaseId, refund, origin);
      expect(await row(refund.id)).toMatchObject({ email_attempted_at: null, email_sent_at: null });

      expect(await run()).toEqual({ claimed: 1, sent: 1, failed: 0, released: 0 });
      const [[first], [retry]] = mocks.sendEmail.mock.calls;
      expect(retry).toEqual({ subject: first.subject, html: first.html, to: first.to });
      expect(retry).toMatchObject({ to: buyer.email, subject: `Your refund for ${tier.name}` });
      expect((await row(refund.id)).email_sent_at).not.toBeNull();

      expect(await run()).toMatchObject({ claimed: 0 });
      await sendRefundIssuedEmail(db, purchaseId, refund, origin);
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
    }));

  it("skips refunds too old, too recent or already emailed, and deleted accounts", () =>
    withFixtures(async (fixtures) => {
      await trackedRefund(fixtures, { created_at: ago(3 * day + minute) });
      await trackedRefund(fixtures, { created_at: ago(5 * minute) });
      await trackedRefund(fixtures, { email_attempted_at: ago(hour), email_sent_at: ago(hour) });
      const deleted = await trackedRefund(fixtures);
      const { error } = await db
        .from(TABLES.userInfo)
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", deleted.buyer.id);
      if (error) throw error;
      expect(await run()).toMatchObject({ claimed: 0 });

      const { refund } = await trackedRefund(fixtures, { created_at: ago(3 * day - 5 * minute) });
      expect((await claimRefundEmails(db, 25, mocks.refundIds)).map((claim) => claim.squareRefundId)).toEqual([
        refund.id,
      ]);
    }));

  it("never picks up a refund the webhook didn't mean to email", () =>
    withFixtures(async (fixtures) => {
      const { purchaseId, refund } = await trackedRefund(fixtures);
      // The webhook adds a row only for a refund it is about to email; without
      // one, a refunded purchase is not a candidate.
      const { error } = await db.from(TABLES.purchaseRefundEmails).delete().eq("purchase_id", purchaseId);
      if (error) throw error;
      expect(await claimRefundEmails(db, 25, [refund.id])).toEqual([]);
    }));

  it("shares its claim with the webhook, and recovers one left by a function that died", () =>
    withFixtures(async (fixtures) => {
      const tracked = await trackedRefund(fixtures);
      const race = await Promise.all(
        Array.from({ length: 10 }, async (_, index) =>
          index % 2 ? await webhookClaim(tracked) : (await claimRefundEmails(db, 25, [tracked.refund.id])).length > 0
        )
      );
      expect(race.filter(Boolean)).toHaveLength(1);
      expect(await run()).toMatchObject({ claimed: 0 });

      await update(tracked.refund.id, { email_attempted_at: ago(16 * minute) });
      const claims = await Promise.all(
        Array.from({ length: 6 }, () => claimRefundEmails(db, 25, [tracked.refund.id]))
      );
      expect(claims.flat()).toHaveLength(1);
      expect(await webhookClaim(tracked)).toBe(false);
    }));

  it("gives up after five failures, waiting longer after each", () =>
    withFixtures(async (fixtures) => {
      const { refund } = await trackedRefund(fixtures);
      mocks.sendEmail.mockRejectedValue(new mocks.EmailSendError("validation_error"));

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        expect(await run()).toMatchObject({ claimed: 1, failed: 1 });
        const current = await row(refund.id);
        expect(current).toMatchObject({ email_attempts: attempt, email_attempted_at: null });
        expect((Date.parse(current.email_retry_at!) - Date.now()) / hour).toBeCloseTo(attempt, 1);

        expect(await run()).toMatchObject({ claimed: 0 });
        await update(refund.id, { email_retry_at: ago(minute) });
      }
      expect(await run()).toMatchObject({ claimed: 0 });
      expect(mocks.sendEmail).toHaveBeenCalledTimes(5);
    }));

  it("stops on a quota error without counting an attempt", () =>
    withFixtures(async (fixtures) => {
      const first = await trackedRefund(fixtures, { created_at: ago(2 * hour) });
      const second = await trackedRefund(fixtures);
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));

      expect(await run()).toEqual({ claimed: 2, sent: 0, failed: 0, released: 2, stopped: "daily_quota_exceeded" });
      for (const { refund } of [first, second]) {
        expect(await row(refund.id)).toMatchObject({
          email_attempts: 0,
          email_attempted_at: null,
          email_retry_at: null,
        });
      }
      expect(await run()).toMatchObject({ claimed: 2, sent: 2 });
    }));

  it("is out of a member's reach", () =>
    withFixtures(async (fixtures) => {
      const { buyer } = await trackedRefund(fixtures);
      for (const client of [clientAs(buyer), clientAs(null)]) {
        expect((await client.rpc("claim_refund_emails", { p_limit: 1 })).error?.code).toBe("42501");
      }
    }));
});
