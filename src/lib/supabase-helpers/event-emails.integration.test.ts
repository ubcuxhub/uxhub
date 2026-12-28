/**
 * The event manager's Emails tab against the local database: its counts match
 * what the jobs would claim, a save refuses a value that changed, and the event
 * builder can't overwrite either setting, however old its page or draft. Counts
 * that need a backdated record are in supabase/tests/event-emails.sql.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clientAs, createIntegrationClient, withFixtures, type Fixtures } from "@/test/integration";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const guards = vi.hoisted(() => ({ requireAdmin: vi.fn(), requireManager: vi.fn() }));
vi.mock("@/lib/auth/guards", () => guards);

import { saveAdminEventAction, type SaveAdminEventInput } from "@/features/admin/actions";
import { defaultFormState } from "@/features/admin/components/event-form/event-form-schema";
import { eventWorkingDocument } from "@/features/admin/lib/event-presentation";
import { workingDocumentSaveInput } from "@/features/admin/lib/event-working-save";
import { plainDescription } from "@/lib/event-description";
import type { Json } from "@/lib/supabase/database.types";

import { claimApplicationEmails, completeApplicationEmail } from "./application-emails";
import { fetchEventApplicationSettings } from "./event-application-settings";
import {
  fetchBulkEmailsUsedToday,
  fetchEventEmailStatus,
  fetchEventEmailMessage,
  fetchEventEmailSettings,
  saveApplicationReceivedEnabled,
  saveEventEmailMessage,
  saveEventReminderSchedule,
} from "./event-emails";
import { cancelEvent } from "./event-lifecycle";
import { claimEventReminders, completeEventReminder } from "./event-reminders";
import { fetchEventById } from "./events";

const db = createIntegrationClient();

const hour = 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const laptop = plainDescription("Bring a laptop");
const charger = plainDescription("Bring a charger");
const json = (value: unknown) => value as Json;

beforeEach(() => {
  guards.requireAdmin.mockResolvedValue({ id: "admin" });
});

/** An event tomorrow with released decisions: `rejected` of them, and as many tickets. */
async function sendingEvent(fixtures: Fixtures, people: number) {
  const event = await fixtures.createEvent({
    status: "active",
    requires_application: true,
    starts_at: at(20 * hour),
    ends_at: at(22 * hour),
    registration_opens_at: at(-96 * hour),
    registration_closes_at: at(-hour),
    reminder_schedule: "1d",
  });
  const settings = await db.from("event_application_settings").insert({ event_id: event.id, decisions_release_at: at(-hour) });
  if (settings.error) throw settings.error;
  for (let index = 0; index < people; index += 1) {
    const applicant = await fixtures.createUser();
    const holder = await fixtures.createUser();
    const application = await db.from("event_applications").insert({
      event_id: event.id, user_id: applicant.id, status: "rejected", submitted_at: at(-72 * hour),
    });
    if (application.error) throw application.error;
    const ticket = await db.from("event_tickets").insert({ event_id: event.id, user_id: holder.id, created_at: at(-72 * hour) });
    if (ticket.error) throw ticket.error;
  }
  return event;
}

describe("event_email_status", () => {
  it("counts what the jobs would claim, and keeps claims in flight in view", () =>
    withFixtures(async (fixtures) => {
      const event = await sendingEvent(fixtures, 3);
      const eventIds = [event.id];
      const other = await fixtures.createEvent({ slug: `other-${fixtures.tag}` });
      expect(await fetchEventEmailStatus(db, event.id)).toMatchObject({
        rejected: { sent: 0, waiting: 3, failed: 0 },
        event_reminder: { sent: 0, waiting: 3, failed: 0 },
        accepted: { sent: 0, waiting: 0, failed: 0 },
      });

      // Two are being sent, the third still waits: none disappears.
      const decisions = await claimApplicationEmails(db, 2, { dailyCap: null, eventIds });
      expect((await fetchEventEmailStatus(db, event.id)).rejected).toEqual({ sent: 0, waiting: 3, failed: 0 });
      await completeApplicationEmail(db, decisions[0].deliveryId, { sent: true });
      await completeApplicationEmail(db, decisions[1].deliveryId, { sent: false, errorCode: "daily_quota_exceeded" });
      expect((await fetchEventEmailStatus(db, event.id)).rejected).toEqual({ sent: 1, waiting: 2, failed: 0 });
      expect(await claimApplicationEmails(db, 25, { dailyCap: null, eventIds })).toHaveLength(2);

      const [reminder] = await claimEventReminders(db, 1, { dailyCap: null, eventIds });
      await completeEventReminder(db, reminder.sendId, { sent: true });
      expect((await fetchEventEmailStatus(db, event.id)).event_reminder).toEqual({ sent: 1, waiting: 2, failed: 0 });

      expect(Object.values(await fetchEventEmailStatus(db, other.id)).every((row) => row.sent + row.waiting + row.failed === 0)).toBe(true);
    }));

  it("moves an email that used every attempt to failed", () =>
    withFixtures(async (fixtures) => {
      const event = await sendingEvent(fixtures, 1);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const [claimed] = await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] });
        await completeApplicationEmail(db, claimed.deliveryId, { sent: false, errorCode: "invalid_to" });
      }
      expect(await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] })).toEqual([]);
      expect((await fetchEventEmailStatus(db, event.id)).rejected).toEqual({ sent: 0, waiting: 0, failed: 1 });
    }));

  it("is closed to members, execs and visitors, like the saves", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent();
      const clients = [
        clientAs(null),
        clientAs(await fixtures.createUser({ role_access: "basic" })),
        clientAs(await fixtures.createUser({ role_access: "admin" })),
      ];
      for (const client of clients) {
        await expect(fetchEventEmailStatus(client, event.id)).rejects.toMatchObject({ code: "42501" });
        await expect(fetchBulkEmailsUsedToday(client)).rejects.toMatchObject({ code: "42501" });
        await expect(saveEventEmailMessage(client, event.id, "accepted", laptop, null)).rejects.toMatchObject({ code: "42501" });
        await expect(saveEventReminderSchedule(client, event.id, "off", "1d")).rejects.toMatchObject({ code: "42501" });
        await expect(saveEventEmailMessage(client, event.id, "received", laptop, null)).rejects.toMatchObject({ code: "42501" });
        await expect(saveApplicationReceivedEnabled(client, event.id, false, true)).rejects.toMatchObject({ code: "42501" });
        await expect(fetchEventEmailSettings(client, event.id)).rejects.toMatchObject({ code: "42501" });
      }
      expect(await fetchEventApplicationSettings(db, event.id)).toBeNull();
    }));
});

it("reads today's use without waiting for a claim", async () => {
  expect(await fetchBulkEmailsUsedToday(db)).toBeGreaterThanOrEqual(0);
});

describe("saving a message", () => {
  it("saves one email's message and refuses a version someone replaced", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      const stored = async () => (await fetchEventApplicationSettings(db, event.id))?.decision_messages;

      expect(await saveEventEmailMessage(db, event.id, "accepted", laptop, null)).toBe("saved");
      expect(await stored()).toEqual({ accepted: laptop });

      // A second exec, whose page loaded before that save.
      expect(await saveEventEmailMessage(db, event.id, "accepted", charger, null)).toBe("conflict");
      expect(await stored()).toEqual({ accepted: laptop });
      // Another email doesn't conflict, and the first exec's retry succeeds.
      expect(await saveEventEmailMessage(db, event.id, "rejected", charger, null)).toBe("saved");
      expect(await saveEventEmailMessage(db, event.id, "accepted", laptop, null)).toBe("saved");

      expect(await saveEventEmailMessage(db, event.id, "accepted", null, json(laptop))).toBe("saved");
      expect(await stored()).toEqual({ accepted: null, rejected: charger });
    }));

  it("keeps the other emails' messages in their own settings, with the same checks", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toBeNull();
      expect(await saveEventEmailMessage(db, event.id, "registration_confirmed", laptop, null)).toBe("saved");
      expect(await saveEventEmailMessage(db, event.id, "registration_confirmed", charger, null)).toBe("conflict");
      expect(await saveEventEmailMessage(db, event.id, "event_reminder", charger, null)).toBe("saved");
      expect(await fetchEventEmailSettings(db, event.id)).toEqual({
        event_id: event.id,
        messages: { registration_confirmed: laptop, event_reminder: charger },
        application_received_enabled: true,
      });
      expect(await fetchEventApplicationSettings(db, event.id)).toBeNull();
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toEqual(laptop);
      expect(await saveEventEmailMessage(db, event.id, "registration_confirmed", null, json(laptop))).toBe("saved");
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toBeNull();

      // Only the functions write, even for the service role.
      const write = await db.from("event_email_settings").update({ application_received_enabled: false }).eq("event_id", event.id);
      expect(write.error?.code).toBe("42501");
      const unknown = await db.rpc("save_event_email_message", { p_event_id: event.id, p_email: "refund_issued", p_message: json(laptop), p_expected: null });
      expect(unknown.error).not.toBeNull();
    }));

  it("switches Application received against the value it loaded", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      expect(await saveApplicationReceivedEnabled(db, event.id, false, true)).toBe("saved");
      // A retry succeeds; a page that still says "off to on" from before doesn't.
      expect(await saveApplicationReceivedEnabled(db, event.id, false, true)).toBe("saved");
      expect(await saveApplicationReceivedEnabled(db, event.id, true, true)).toBe("conflict");
      expect(await saveApplicationReceivedEnabled(db, event.id, true, false)).toBe("saved");
    }));

  it("reaches emails not sent yet, and a blank one sends the standard email", () =>
    withFixtures(async (fixtures) => {
      const event = await sendingEvent(fixtures, 2);
      const claim = async () => (await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] }))[0];
      await saveEventEmailMessage(db, event.id, "rejected", laptop, null);
      expect((await claim()).message).toEqual(laptop);
      await saveEventEmailMessage(db, event.id, "rejected", null, json(laptop));
      expect((await claim()).message).toBeNull();
      // The release time set beside the messages is untouched.
      expect((await fetchEventApplicationSettings(db, event.id))?.decisions_release_at).not.toBeNull();
    }));
});

describe("saving the reminder choice", () => {
  it("saves it, and refuses one that changed since", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "active", reminder_schedule: "1d" });
      expect(await saveEventReminderSchedule(db, event.id, "both", "1d")).toBe("saved");
      expect(await saveEventReminderSchedule(db, event.id, "off", "1d")).toBe("conflict");
      expect(await saveEventReminderSchedule(db, event.id, "both", "1d")).toBe("saved");
      expect((await fetchEventById(db, event.id))?.reminder_schedule).toBe("both");
    }));

  it("refuses every setting once the event is over or gone", () =>
    withFixtures(async (fixtures) => {
      const ended = await fixtures.createEvent({ status: "active", starts_at: at(-3 * hour), ends_at: at(-hour) });
      const canceled = await fixtures.createEvent({ slug: `canceled-${fixtures.tag}`, status: "active" });
      await cancelEvent(db, canceled.id, null, randomUUID());
      for (const id of [ended.id, canceled.id, randomUUID()]) {
        expect(await saveEventReminderSchedule(db, id, "off", "1d")).toBe("locked");
        expect(await saveEventEmailMessage(db, id, "accepted", laptop, null)).toBe("locked");
        expect(await saveEventEmailMessage(db, id, "event_reminder", laptop, null)).toBe("locked");
        expect(await saveApplicationReceivedEnabled(db, id, false, true)).toBe("locked");
      }
    }));
});

describe("the event builder", () => {
  const input = (event: Awaited<ReturnType<typeof fetchEventById>>, changes: object = {}): SaveAdminEventInput => ({
    eventId: event?.id,
    expectedRevision: event?.revision,
    expectedImageUrl: null,
    event: { name: "Renamed", short_description: "Short", description: "Long", status: "draft" },
    checkInSessions: [], mentorIds: [], sponsorIds: [], applicationQuestions: [],
    ...changes,
  });

  async function savedInTab(fixtures: Fixtures) {
    const event = await fixtures.createEvent({ status: "draft" });
    await saveEventEmailMessage(db, event.id, "accepted", laptop, null);
    await saveEventReminderSchedule(db, event.id, "both", "1d");
    return (await fetchEventById(db, event.id))!;
  }
  async function expectUntouched(eventId: string) {
    expect((await fetchEventById(db, eventId))?.reminder_schedule).toBe("both");
    expect((await fetchEventApplicationSettings(db, eventId))?.decision_messages).toEqual({ accepted: laptop });
  }
  const stale = { reminder_schedule: "off", decision_messages: { accepted: charger, waitlisted: null, rejected: null } };

  it("ignores both settings from a page left open", () =>
    withFixtures(async (fixtures) => {
      const event = await savedInTab(fixtures);
      const request = input(event, {
        event: { ...input(event).event, reminder_schedule: stale.reminder_schedule },
        applicationTiming: { decisions_release_at: "2099-01-01T00:00:00Z", confirmation_deadline: null, decision_messages: stale.decision_messages },
      });
      expect(await saveAdminEventAction(request)).not.toHaveProperty("error");
      expect((await fetchEventById(db, event.id))?.name).toBe("Renamed");
      expect((await fetchEventApplicationSettings(db, event.id))?.decisions_release_at).not.toBeNull();
      await expectUntouched(event.id);
    }));

  it("ignores both settings in an old working document, saved or published", () =>
    withFixtures(async (fixtures) => {
      const event = await savedInTab(fixtures);
      const document = {
        version: 1, checkInEvents: [], mentors: [], sponsors: [], applicationTemplate: [],
        formState: { ...defaultFormState, ...stale, name: "From the draft", pricing_mode: "free" },
      };
      // Written as the old code left it, both settings included.
      const { error } = await db.from("events").update({ working_document: json(document) }).eq("id", event.id);
      if (error) throw error;
      const loaded = (await fetchEventById(db, event.id))!;
      expect(eventWorkingDocument(loaded)?.formState).not.toHaveProperty("reminder_schedule");

      const publish = workingDocumentSaveInput(loaded, {
        status: "draft", publish_at: null, starts_at: null, ends_at: null, registration_opens_at: null, registration_closes_at: null,
      })!;
      expect(publish.event).not.toHaveProperty("reminder_schedule");
      expect(publish.applicationTiming).not.toHaveProperty("decision_messages");
      expect(await saveAdminEventAction(publish)).not.toHaveProperty("error");
      expect((await fetchEventById(db, event.id))?.name).toBe("From the draft");
      await expectUntouched(event.id);
    }));

  it("leaves a new event at the default reminder", () =>
    withFixtures(async (fixtures) => {
      const result = await saveAdminEventAction(
        input(null, {
          event: { name: `New ${fixtures.tag}`, short_description: "Short", description: "Long", status: "draft", regular_price: 0, member_price: 0 },
        })
      );
      if ("error" in result) throw new Error(result.error);
      fixtures.track("events", result.id);
      expect((await fetchEventById(db, result.id))?.reminder_schedule).toBe("1d");
    }));
});
