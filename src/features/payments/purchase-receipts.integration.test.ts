/**
 * The receipt retry job's route against the local database: which purchases it
 * claims, and how each outcome is recorded. Only sending is mocked. The route
 * claims every due receipt, so the claim is narrowed to the test's own
 * purchases. The job's signing is covered in supabase/tests/purchase-receipts.sql.
 */
import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  claimPurchaseConfirmationEmail,
  claimPurchaseReceipts,
  fetchPurchaseById,
} from "@/lib/supabase-helpers/purchases";
import { TABLES } from "@/lib/supabase-helpers/tables";
import { plainDescription } from "@/lib/event-description";
import type { Database } from "@/lib/supabase/database.types";
import { changeEventEmail } from "@/test/event-emails";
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
  return { sendEmail: vi.fn(), EmailSendError, purchaseIds: [] as string[] };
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
    claimPurchaseReceipts: (db: Parameters<typeof actual.claimPurchaseReceipts>[0], limit: number) =>
      actual.claimPurchaseReceipts(db, limit, mocks.purchaseIds),
  };
});

const { POST } = await import("@/app/api/internal/purchase-receipts/route");
const { sendPurchaseConfirmationEmail } = await import("./confirmation-email");

const db = createIntegrationClient();
const SECRET = "integration-secret";

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

type PurchaseInsert = Database["public"]["Tables"]["purchases"]["Insert"];

beforeEach(() => {
  vi.stubEnv("APPLICATION_EMAILS_SECRET", SECRET);
  mocks.sendEmail.mockReset();
  mocks.sendEmail.mockResolvedValue(true);
  mocks.purchaseIds = [];
});
afterEach(() => vi.unstubAllEnvs());

async function run() {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await POST(
    new Request("https://www.ubcuxhub.ca/api/internal/purchase-receipts", {
      method: "POST",
      headers: {
        "x-purchase-receipts-timestamp": timestamp,
        "x-purchase-receipts-signature": createHmac("sha256", SECRET)
          .update(`purchase-receipts:${timestamp}`)
          .digest("hex"),
      },
    })
  );
  expect(response.status).toBe(200);
  return response.json();
}

async function insertPurchase(values: Partial<PurchaseInsert> & Pick<PurchaseInsert, "user_id" | "kind">) {
  const { data, error } = await db
    .from(TABLES.purchases)
    .insert({
      status: "completed",
      amount_cents: 2000,
      currency: "CAD",
      idempotency_key: `it-${randomUUID()}`,
      fulfilled_at: ago(hour),
      ...values,
    })
    .select()
    .single();
  if (error) throw error;
  mocks.purchaseIds.push(data.id);
  return data;
}

let tiers = 0;
async function membershipPurchase(fixtures: Fixtures, values: Partial<PurchaseInsert> = {}) {
  tiers += 1;
  const tier = await fixtures.createMembershipType({
    name: `Receipt tier ${fixtures.tag} ${tiers}`,
    slug: `integration-receipt-${fixtures.tag}-${tiers}`,
  });
  const buyer = await fixtures.createUser();
  const purchase = await insertPurchase({ user_id: buyer.id, kind: "membership", membership_type_id: tier.id, ...values });
  return { buyer, purchase };
}

async function update(purchaseId: string, values: Database["public"]["Tables"]["purchases"]["Update"]) {
  const { error } = await db.from(TABLES.purchases).update(values).eq("id", purchaseId);
  if (error) throw error;
}

describe("the receipt retry job", () => {
  it("sends a receipt that never went out, once, even with student events off", () =>
    withFixtures(async (fixtures) => {
      const { buyer, purchase } = await membershipPurchase(fixtures);

      // Checkout's own send hit the quota.
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendPurchaseConfirmationEmail(db, purchase.id);
      expect((await fetchPurchaseById(db, purchase.id))?.confirmation_email_sent_at).toBeNull();
      mocks.sendEmail.mockClear();

      expect(await run()).toEqual({ claimed: 1, sent: 1, failed: 0, released: 0 });
      expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: buyer.email }));
      expect((await fetchPurchaseById(db, purchase.id))?.confirmation_email_sent_at).not.toBeNull();

      expect(await run()).toMatchObject({ claimed: 0 });
      await sendPurchaseConfirmationEmail(db, purchase.id);
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    }));

  it.each([["paid", 2000], ["free", 0]])("carries the event's message in a %s ticket's receipt, at once and on a retry", (_name, amount) =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "active", regular_price: amount / 100 });
      const buyer = await fixtures.createUser();
      const purchase = await insertPurchase({ user_id: buyer.id, kind: "event_ticket", event_id: event.id, amount_cents: amount });
      const message = plainDescription("Bring a laptop");
      await changeEventEmail(db, event.id, "registration_confirmed", { message });
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendPurchaseConfirmationEmail(db, purchase.id);
      expect(await run()).toMatchObject({ sent: 1 });
      const [[first], [retry]] = mocks.sendEmail.mock.calls;
      expect(retry).toEqual(first);
      expect(first.html.indexOf("Bring a laptop")).toBeGreaterThan(first.html.indexOf(purchase.id));
      expect(first.html).toContain(amount ? "$20.00" : "$0.00");

      // Malformed: the standard receipt, first time and on a retry.
      await changeEventEmail(db, event.id, "registration_confirmed", { message: ["oops"] as never });
      const other = await insertPurchase({ user_id: buyer.id, kind: "event_ticket", event_id: event.id, amount_cents: amount });
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendPurchaseConfirmationEmail(db, other.id);
      expect(await run()).toMatchObject({ sent: 1 });
      for (const [email] of mocks.sendEmail.mock.calls.slice(2)) {
        expect(email.html).toContain(other.id);
        expect(email.html).not.toContain("oops");
      }
    }));

  it("skips purchases too old, too recent, sent, unfulfilled or unpaid, and deleted accounts", () =>
    withFixtures(async (fixtures) => {
      await membershipPurchase(fixtures, { fulfilled_at: ago(3 * day + minute) });
      await membershipPurchase(fixtures, { fulfilled_at: ago(5 * minute) });
      await membershipPurchase(fixtures, { confirmation_email_sent_at: ago(hour) });
      await membershipPurchase(fixtures, { fulfilled_at: null });
      await membershipPurchase(fixtures, { status: "canceled" });
      const deleted = await membershipPurchase(fixtures);
      const { error } = await db
        .from(TABLES.userInfo)
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", deleted.buyer.id);
      if (error) throw error;
      expect(await run()).toMatchObject({ claimed: 0 });

      const { purchase } = await membershipPurchase(fixtures, { fulfilled_at: ago(3 * day - 5 * minute) });
      expect((await claimPurchaseReceipts(db, 25, mocks.purchaseIds)).map((row) => row.purchaseId)).toEqual([purchase.id]);
    }));

  it("skips a ticket refunded in full, but not one refunded in part", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "active", regular_price: 20 });
      const [full, part] = [await fixtures.createUser(), await fixtures.createUser()];
      const ticket = { kind: "event_ticket", event_id: event.id, refunded_at: ago(minute) };
      await insertPurchase({ ...ticket, user_id: full.id, refunded_cents: 2000 });
      await insertPurchase({ ...ticket, user_id: part.id, refunded_cents: 500 });

      expect(await run()).toMatchObject({ claimed: 1, sent: 1 });
      expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: part.email }));
    }));

  it("shares its claim with checkout, and recovers one left by a function that died", () =>
    withFixtures(async (fixtures) => {
      const { purchase } = await membershipPurchase(fixtures);
      expect(await claimPurchaseConfirmationEmail(db, purchase.id)).not.toBeNull();
      expect(await run()).toMatchObject({ claimed: 0 });

      await update(purchase.id, { confirmation_email_attempted_at: ago(16 * minute) });
      const claims = await Promise.all(
        Array.from({ length: 6 }, () => claimPurchaseReceipts(db, 25, [purchase.id]))
      );
      expect(claims.flat()).toHaveLength(1);
      expect(await claimPurchaseConfirmationEmail(db, purchase.id)).toBeNull();
    }));

  it("gives up after five failures, waiting longer after each", () =>
    withFixtures(async (fixtures) => {
      const { purchase } = await membershipPurchase(fixtures);
      mocks.sendEmail.mockRejectedValue(new mocks.EmailSendError("validation_error"));

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        expect(await run()).toMatchObject({ claimed: 1, failed: 1 });
        const row = await fetchPurchaseById(db, purchase.id);
        expect(row).toMatchObject({ confirmation_email_attempts: attempt, confirmation_email_attempted_at: null });
        const waitHours = (Date.parse(row!.confirmation_email_retry_at!) - Date.now()) / hour;
        expect(waitHours).toBeCloseTo(attempt, 1);

        expect(await run()).toMatchObject({ claimed: 0 });
        await update(purchase.id, { confirmation_email_retry_at: ago(minute) });
      }
      expect(await run()).toMatchObject({ claimed: 0 });
      expect(mocks.sendEmail).toHaveBeenCalledTimes(5);
    }));

  it("stops on a quota error without counting an attempt", () =>
    withFixtures(async (fixtures) => {
      const first = await membershipPurchase(fixtures, { fulfilled_at: ago(2 * hour) });
      const second = await membershipPurchase(fixtures);
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));

      expect(await run()).toEqual({ claimed: 2, sent: 0, failed: 0, released: 2, stopped: "daily_quota_exceeded" });
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
      for (const { purchase } of [first, second]) {
        expect(await fetchPurchaseById(db, purchase.id)).toMatchObject({
          confirmation_email_attempts: 0,
          confirmation_email_attempted_at: null,
          confirmation_email_retry_at: null,
        });
      }

      expect(await run()).toMatchObject({ claimed: 2, sent: 2 });
    }));

  it("is out of a member's reach", () =>
    withFixtures(async (fixtures) => {
      const { buyer, purchase } = await membershipPurchase(fixtures, { confirmation_email_attempts: 2 });
      const stranger = await fixtures.createUser();

      const write = await clientAs(buyer)
        .from(TABLES.purchases)
        .update({ confirmation_email_attempts: 0 })
        .eq("id", purchase.id)
        .select();
      expect(write.data ?? []).toEqual([]);
      const read = await clientAs(stranger).from(TABLES.purchases).select("confirmation_email_attempts").eq("id", purchase.id);
      expect(read.data).toEqual([]);
      expect((await clientAs(buyer).rpc("claim_purchase_receipts", { p_limit: 1 })).error?.code).toBe("42501");
      expect((await fetchPurchaseById(db, purchase.id))?.confirmation_email_attempts).toBe(2);
    }));
});
