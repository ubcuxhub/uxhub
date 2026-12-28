/**
 * The daily cap application emails and event reminders share, against the
 * local database. Claims, and the count behind the cap, are narrowed to the
 * test's own events, so what a seeded database sent today doesn't matter. The
 * UTC day boundary needs backdated sends: supabase/tests/bulk-email-cap.sql.
 */
import { describe, expect, it } from "vitest";

import { createIntegrationClient, withFixtures, type Fixtures } from "@/test/integration";

import { claimApplicationEmails, completeApplicationEmail, releaseApplicationEmails } from "./application-emails";
import { claimEventReminders, completeEventReminder } from "./event-reminders";

const db = createIntegrationClient();

const hour = 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

/** An event with `count` waitlisted decisions due, and one with `count` day-before reminders due. */
async function dueEmails(fixtures: Fixtures, count: number) {
  const applications = await fixtures.createEvent({
    slug: `integration-cap-applications-${fixtures.tag}`,
    status: "active",
    requires_application: true,
    starts_at: at(10 * 24 * hour),
    ends_at: at(10 * 24 * hour + 2 * hour),
    registration_opens_at: at(-2 * 24 * hour),
    registration_closes_at: at(-hour),
  });
  const settings = await db
    .from("event_application_settings")
    .insert({ event_id: applications.id, decisions_release_at: at(-hour) });
  if (settings.error) throw settings.error;
  const reminders = await fixtures.createEvent({
    slug: `integration-cap-reminders-${fixtures.tag}`,
    status: "active",
    starts_at: at(20 * hour),
    ends_at: at(22 * hour),
    reminder_schedule: "1d",
  });

  for (let index = 0; index < count; index += 1) {
    const member = await fixtures.createUser();
    const application = await db.from("event_applications").insert({
      event_id: applications.id,
      user_id: member.id,
      status: "waitlisted",
      submitted_at: at(-3 * 24 * hour),
    });
    if (application.error) throw application.error;
    const ticket = await db
      .from("event_tickets")
      .insert({ event_id: reminders.id, user_id: member.id, created_at: at(-3 * 24 * hour) });
    if (ticket.error) throw ticket.error;
  }

  const eventIds = [applications.id, reminders.id];
  return {
    eventIds,
    decisions: (dailyCap: number | null, limit = 25) => claimApplicationEmails(db, limit, { dailyCap, eventIds }),
    reminders: (dailyCap: number | null, limit = 25) => claimEventReminders(db, limit, { dailyCap, eventIds }),
  };
}

describe("the daily bulk email cap", () => {
  it("counts both queues, sent and in flight, and frees what was released or failed", () =>
    withFixtures(async (fixtures) => {
      const due = await dueEmails(fixtures, 4);

      const decisions = await due.decisions(4, 3);
      expect(decisions).toHaveLength(3);
      // Three decisions in flight leave one reminder.
      const [reminder, ...others] = await due.reminders(4);
      expect(others).toEqual([]);
      expect(await due.reminders(4)).toEqual([]);
      expect(await due.decisions(4)).toEqual([]);

      // Sent ones still count.
      expect(await completeEventReminder(db, reminder.sendId, { sent: true })).toBe(1);
      expect(await completeApplicationEmail(db, decisions[0].deliveryId, { sent: true })).toBe(1);
      expect(await due.reminders(4)).toEqual([]);

      // One handed back and one refused: neither went out.
      await releaseApplicationEmails(db, [decisions[1].deliveryId], "rate_limit_exceeded");
      await completeApplicationEmail(db, decisions[2].deliveryId, { sent: false, errorCode: "validation_error" });
      expect(await due.reminders(4)).toHaveLength(2);
      expect(await due.decisions(4)).toEqual([]);

      // Raised, then lowered below what already went out.
      expect(await due.decisions(5)).toHaveLength(1);
      expect(await due.decisions(1)).toEqual([]);
      expect(await due.decisions(0)).toEqual([]);
    }));

  it("holds when both queues claim at once", () =>
    withFixtures(async (fixtures) => {
      const due = await dueEmails(fixtures, 5);
      const claims = await Promise.all(
        Array.from({ length: 8 }, (_, index) => (index % 2 ? due.decisions(5, 3) : due.reminders(5, 3)))
      );
      expect(claims.flat()).toHaveLength(5);
    }));

  it("claims everything due when lifted, or when called as the deployed code does", () =>
    withFixtures(async (fixtures) => {
      const due = await dueEmails(fixtures, 3);
      expect(await due.decisions(0)).toEqual([]);
      expect(await due.decisions(null)).toHaveLength(3);

      const { data, error } = await db.rpc("claim_event_reminders", { p_limit: 50, p_event_ids: due.eventIds });
      expect(error).toBeNull();
      expect(data).toHaveLength(3);
      const old = await db.rpc("claim_application_emails", { p_limit: 25, p_event_ids: due.eventIds });
      expect(old.error).toBeNull();
      expect(old.data).toEqual([]);
    }));
});
