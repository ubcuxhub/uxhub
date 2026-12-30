/**
 * "Application received" emails against the local database: the submit
 * action's send and the application emails job together, so one that fails is
 * retried once and only once, and a hidden decision never shows. Only sending
 * is mocked. Claims are narrowed to the test's own events.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  claimApplicationEmails,
  claimReceivedApplicationEmail,
  completeApplicationEmail,
  releaseApplicationEmails,
} from "@/lib/supabase-helpers/application-emails";
import { fetchEventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import { plainDescription } from "@/lib/event-description";
import type { Database } from "@/lib/supabase/database.types";
import { changeEventEmail } from "@/test/event-emails";
import { clientAs, createIntegrationClient, withFixtures, type Fixtures } from "@/test/integration";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/flags", () => ({ FLAGS: { studentEvents: true } }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), flush: vi.fn() }));

const mocks = vi.hoisted(() => {
  class EmailSendError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return { sendEmail: vi.fn(), EmailSendError, eventIds: [] as string[] };
});
vi.mock("@/lib/email/client", () => ({ sendEmail: mocks.sendEmail, EmailSendError: mocks.EmailSendError }));
vi.mock("@/lib/supabase/admin", async () => {
  const { createIntegrationClient: create } = await import("@/test/integration");
  return { supabaseAdmin: create() };
});
vi.mock("@/lib/supabase-helpers/application-emails", async (original) => {
  const actual = await original<typeof import("@/lib/supabase-helpers/application-emails")>();
  return {
    ...actual,
    claimApplicationEmails: (
      db: Parameters<typeof actual.claimApplicationEmails>[0],
      limit: number,
      options: Parameters<typeof actual.claimApplicationEmails>[2]
    ) => actual.claimApplicationEmails(db, limit, { eventIds: mocks.eventIds, ...options }),
  };
});

const { POST } = await import("@/app/api/internal/application-emails/route");
const { claimApplicationReceivedEmail, sendApplicationReceivedEmail } = await import("./received-email");

const db = createIntegrationClient();
const SECRET = "integration-secret";
const ORIGIN = "https://www.ubcuxhub.ca";
const hour = 60 * 60 * 1000;
const day = 24 * hour;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

type Status = Database["public"]["Enums"]["event_application_status"];

beforeEach(() => {
  vi.stubEnv("APPLICATION_EMAILS_SECRET", SECRET);
  mocks.sendEmail.mockReset();
  mocks.sendEmail.mockResolvedValue(true);
  mocks.eventIds = [];
});
afterEach(() => vi.unstubAllEnvs());

let events = 0;
async function applicationEvent(fixtures: Fixtures, releaseAt: string | null) {
  events += 1;
  const event = await fixtures.createEvent({
    name: `Integration received ${fixtures.tag} ${events}`,
    slug: `integration-received-${fixtures.tag}-${events}`,
    status: "active",
    requires_application: true,
    starts_at: at(10 * day),
    ends_at: at(10 * day + 2 * hour),
    registration_opens_at: at(-5 * day),
    registration_closes_at: at(day),
  });
  mocks.eventIds.push(event.id);
  if (releaseAt) await release(event.id, releaseAt);
  return event;
}
type Event = Awaited<ReturnType<typeof applicationEvent>>;

async function release(eventId: string, releaseAt: string) {
  const { error } = await db
    .from("event_application_settings")
    .upsert({ event_id: eventId, decisions_release_at: releaseAt });
  if (error) throw error;
}

async function apply(fixtures: Fixtures, event: Event, status: Status = "submitted", submittedAt = at(0)) {
  const user = await fixtures.createUser({ first_name: "Avery" });
  const { data, error } = await db
    .from("event_applications")
    .insert({
      event_id: event.id,
      user_id: user.id,
      status,
      submitted_at: submittedAt,
      offer_expires_at: status === "accepted" ? at(5 * day) : null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { user, applicationId: data.id };
}

async function update(
  applicationId: string,
  values: Database["public"]["Tables"]["event_applications"]["Update"]
) {
  const { error } = await db.from("event_applications").update(values).eq("id", applicationId);
  if (error) throw error;
}

/** What the submit action does once the RPC reports the transition. */
async function sendNow(event: Event, applicant: Awaited<ReturnType<typeof apply>>) {
  const claim = await claimApplicationReceivedEmail(applicant.applicationId);
  if (claim) await sendApplicationReceivedEmail({ claim, event, origin: ORIGIN, ...applicant });
}

/** Records an email whose first send hit the quota, ready for the job. */
async function queue(applicationId: string) {
  const claim = await claimReceivedApplicationEmail(db, applicationId);
  if (!claim) throw new Error("The received email was not claimed.");
  await releaseApplicationEmails(db, [claim.deliveryId], "daily_quota_exceeded");
  return claim.deliveryId;
}

async function runJob() {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await POST(
    new Request(`${ORIGIN}/api/internal/application-emails`, {
      method: "POST",
      headers: {
        "x-application-emails-timestamp": timestamp,
        "x-application-emails-signature": createHmac("sha256", SECRET)
          .update(`application-emails:${timestamp}`)
          .digest("hex"),
      },
    })
  );
  expect(response.status).toBe(200);
  return response.json();
}

const claimDue = (limit = 25, dailyCap: number | null = null) =>
  claimApplicationEmails(db, limit, { dailyCap });

describe("the application received email", () => {
  it.each(["validation_error", "daily_quota_exceeded"])(
    "is retried once and only once after %s, with the same words",
    (code) =>
      withFixtures(async (fixtures) => {
        const event = await applicationEvent(fixtures, "2099-11-26T06:45:00Z");
        const applicant = await apply(fixtures, event);
        mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError(code));

        await sendNow(event, applicant);
        expect(await runJob()).toEqual({ claimed: 1, sent: 1, failed: 0, released: 0 });

        const [[first], [retry]] = mocks.sendEmail.mock.calls;
        expect(retry).toEqual(first);
        expect(retry.to).toBe(applicant.user.email);
        expect(retry.html).toContain("you’ll hear from us by Wed, Nov 25, 2099.");

        expect(await runJob()).toMatchObject({ claimed: 0 });
        await sendNow(event, applicant);
        expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
      })
  );

  it("carries the event's message, as it is when each one sends", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      await changeEventEmail(db, event.id, "received", { message: plainDescription("Questions? Ask us") });
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendNow(event, await apply(fixtures, event));
      await changeEventEmail(db, event.id, "received", { message: plainDescription("Join the Discord") });
      expect(await runJob()).toMatchObject({ sent: 1 });
      const [[first], [retry]] = mocks.sendEmail.mock.calls;
      expect(first.html).toContain("Questions? Ask us");
      expect(retry.html).toContain("Join the Discord");
      expect(retry.html).not.toContain("Questions? Ask us");

      // Malformed: the standard email goes, first time and on a retry.
      await changeEventEmail(db, event.id, "received", { message: { oops: true } as never });
      mocks.sendEmail.mockRejectedValueOnce(new mocks.EmailSendError("daily_quota_exceeded"));
      await sendNow(event, await apply(fixtures, event));
      expect(await runJob()).toMatchObject({ sent: 1 });
      for (const [email] of mocks.sendEmail.mock.calls.slice(2)) {
        expect(email.html).toContain("UX Hub execs will review it");
        expect(email.html).not.toContain("oops");
      }
    }));

  it("stops while switched off, and never sends the backlog", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const counts = async () => (await fetchEventEmailStatus(db, event.id)).received;
      await sendNow(event, await apply(fixtures, event));
      const waiting = await apply(fixtures, event);
      await queue(waiting.applicationId);
      expect(await counts()).toEqual({ sent: 1, waiting: 1, failed: 0 });

      await changeEventEmail(db, event.id, "received", { enabled: false });
      const during = await apply(fixtures, event);
      await sendNow(event, during);
      expect(await runJob()).toMatchObject({ claimed: 0 });
      expect(await counts()).toEqual({ sent: 1, waiting: 0, failed: 0 });
      // Too late to send by now, but stopped rather than failed.
      await update(waiting.applicationId, { submitted_at: at(-3 * day) });
      expect(await counts()).toEqual({ sent: 1, waiting: 0, failed: 0 });
      await update(waiting.applicationId, { submitted_at: at(-hour) });

      // On again: only people who apply from here on.
      await changeEventEmail(db, event.id, "received", { enabled: true });
      expect(await claimDue()).toEqual([]);
      await sendNow(event, during);
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
      expect(await counts()).toEqual({ sent: 1, waiting: 0, failed: 0 });
      await sendNow(event, await apply(fixtures, event));
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
    }));

  it("isn't sent once switched off between the job's claim and its send", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      await queue((await apply(fixtures, event)).applicationId);
      await queue((await apply(fixtures, event)).applicationId);
      // Off and on again in the middle of the batch: the second was backlog by then.
      mocks.sendEmail.mockImplementationOnce(async () => {
        await changeEventEmail(db, event.id, "received", { enabled: false });
        await changeEventEmail(db, event.id, "received", { enabled: true });
        return true;
      });
      expect(await runJob()).toEqual({ claimed: 2, sent: 1, failed: 0, released: 1 });
      expect(await runJob()).toMatchObject({ claimed: 0 });
      expect((await fetchEventEmailStatus(db, event.id)).received).toEqual({ sent: 1, waiting: 0, failed: 0 });
    }));

  it("isn't sent by the job when the first send worked, or while it is under way", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const applicant = await apply(fixtures, event);
      // The job runs in the middle of the first send.
      mocks.sendEmail.mockImplementationOnce(async () => {
        expect(await runJob()).toMatchObject({ claimed: 0 });
        return true;
      });

      await sendNow(event, applicant);
      expect(await runJob()).toMatchObject({ claimed: 0 });
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    }));

  it("goes to one of many concurrent submits and jobs", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const { applicationId } = await apply(fixtures, event);
      const race = async () => {
        const [submits, jobs] = await Promise.all([
          Promise.all(Array.from({ length: 5 }, () => claimReceivedApplicationEmail(db, applicationId))),
          Promise.all(Array.from({ length: 5 }, () => claimDue())),
        ]);
        return [
          ...submits.flatMap((claim) => (claim ? [claim.deliveryId] : [])),
          ...jobs.flat().map((claim) => claim.deliveryId),
        ];
      };

      const [deliveryId, ...others] = await race();
      expect(others).toEqual([]);
      await releaseApplicationEmails(db, [deliveryId], "rate_limit_exceeded");
      expect(await race()).toEqual([deliveryId]);
    }));

  it("is never sent for an application that recorded none", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const applicant = await apply(fixtures, event);
      expect(await runJob()).toMatchObject({ claimed: 0 });

      // Drafts and applications from long ago can't be recorded.
      await update(applicant.applicationId, { submitted_at: at(-2 * day - hour) });
      expect(await claimReceivedApplicationEmail(db, applicant.applicationId)).toBeNull();
      const draft = await apply(fixtures, event, "draft");
      expect(await claimReceivedApplicationEmail(db, draft.applicationId)).toBeNull();
    }));

  it("stops two days after submission", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const { applicationId } = await apply(fixtures, event);
      const deliveryId = await queue(applicationId);

      await update(applicationId, { submitted_at: at(-2 * day - 60_000) });
      expect(await claimDue()).toEqual([]);
      await update(applicationId, { submitted_at: at(-2 * day + 5 * 60_000) });
      expect((await claimDue()).map((claim) => claim.deliveryId)).toEqual([deliveryId]);
    }));

  it("gives up after five attempts, the first send included", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const applicant = await apply(fixtures, event);
      mocks.sendEmail.mockRejectedValue(new mocks.EmailSendError("validation_error"));

      await sendNow(event, applicant);
      for (let attempt = 2; attempt <= 5; attempt += 1) {
        expect(await runJob()).toMatchObject({ claimed: 1, failed: 1 });
      }
      expect(await runJob()).toMatchObject({ claimed: 0 });
      expect(mocks.sendEmail).toHaveBeenCalledTimes(5);
    }));

  it("goes out the same whether undecided or decided and not released, then stops at release", () =>
    withFixtures(async (fixtures) => {
      const releaseAt = at(3 * day);
      const event = await applicationEvent(fixtures, releaseAt);
      const statuses = ["rejected", "submitted", "accepted", "waitlisted"] as const;
      const applicationIds: string[] = [];
      for (const [index, status] of statuses.entries()) {
        const { applicationId } = await apply(fixtures, event, "submitted", at((index - 10) * 60_000));
        await queue(applicationId);
        await update(applicationId, {
          status,
          offer_expires_at: status === "accepted" ? at(5 * day) : null,
        });
        applicationIds.push(applicationId);
      }

      // In submission order, with nothing that tells them apart.
      const claims = [];
      for (let turn = 0; turn < statuses.length; turn += 1) claims.push(...(await claimDue(1)));
      expect(claims.map((claim) => claim.applicationId)).toEqual(applicationIds);
      for (const claim of claims) {
        expect(claim).toMatchObject({ kind: "received", offerExpiresAt: null, message: null });
        expect(Date.parse(claim.decisionsReleaseAt!)).toBe(Date.parse(releaseAt));
      }

      // Released: decided ones get their decision instead, and the undecided
      // one is still only received, without the date that has passed.
      await releaseApplicationEmails(db, claims.map((claim) => claim.deliveryId), "rate_limit_exceeded");
      await release(event.id, at(-60_000));
      const released = await claimDue();
      expect(released.map((claim) => claim.kind).sort()).toEqual(["accepted", "received", "rejected", "waitlisted"]);
      expect(released.find((claim) => claim.kind === "received")).toMatchObject({
        applicationId: applicationIds[1],
        decisionsReleaseAt: null,
      });
    }));

  it("stops at a decision when none is hidden", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const { applicationId } = await apply(fixtures, event);
      await queue(applicationId);
      await update(applicationId, { status: "waitlisted" });
      expect((await claimDue()).map((claim) => claim.kind)).toEqual(["waitlisted"]);
      expect(await claimReceivedApplicationEmail(db, applicationId)).toBeNull();
    }));

  it("comes last and stays under the cap, while a first send only counts toward it", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, at(-hour));
      const waiting = await apply(fixtures, event, "submitted", at(-day));
      await queue(waiting.applicationId);
      await apply(fixtures, event, "rejected");

      const [first] = await claimDue(1, 2);
      expect(first.kind).toBe("rejected");
      await completeApplicationEmail(db, first.deliveryId, { sent: true });

      // The cap of two has one place left, and a new submission takes it.
      await sendNow(event, await apply(fixtures, event));
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
      expect(await claimDue(25, 2)).toEqual([]);
      // At the cap, a first send still goes.
      await sendNow(event, await apply(fixtures, event));
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
      expect((await claimDue(25, 4)).map((claim) => claim.applicationId)).toEqual([waiting.applicationId]);
    }));

  it("is out of a member's reach", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, null);
      const { user, applicationId } = await apply(fixtures, event);
      for (const client of [clientAs(user), clientAs(null)]) {
        const { error } = await client.rpc("claim_received_application_email", { p_application_id: applicationId });
        expect(error?.code).toBe("42501");
      }
    }));
});
