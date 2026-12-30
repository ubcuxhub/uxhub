/**
 * The event manager's Emails tab against the local database: its counts match
 * what the jobs would claim, a save refuses a value that changed, and the event
 * builder can't overwrite either setting, however old its page or draft. Counts
 * that need a backdated record are in supabase/tests/event-emails.sql.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { changeEventEmail, loadEventEmail } from "@/test/event-emails";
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
  isClaimedEmailStillOn,
  saveEventEmail,
} from "./event-emails";
import { cancelEvent } from "./event-lifecycle";
import { claimEventReminders, completeEventReminder, fetchEventReminderChoice } from "./event-reminders";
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
        for (const email of ["accepted", "received", "event_reminder"] as const) {
          await expect(saveEventEmail(client, event.id, email, { enabled: true, times: ["1d"], message: laptop }, null)).rejects.toMatchObject({ code: "42501" });
        }
        await expect(fetchEventReminderChoice(client, event.id)).rejects.toMatchObject({ code: "42501" });
        await expect(isClaimedEmailStillOn(client, event.id)).rejects.toMatchObject({ code: "42501" });
        await expect(fetchEventEmailSettings(client, event.id)).rejects.toMatchObject({ code: "42501" });
      }
      expect(await fetchEventApplicationSettings(db, event.id)).toBeNull();
    }));
});

it("reads today's use without waiting for a claim", async () => {
  expect(await fetchBulkEmailsUsedToday(db)).toBeGreaterThanOrEqual(0);
});

describe("saving an email", () => {
  it("saves one email's message and refuses a version someone replaced", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      const stored = async () => (await fetchEventApplicationSettings(db, event.id))?.decision_messages;
      const opened = await loadEventEmail(db, event.id, "accepted");

      expect(await changeEventEmail(db, event.id, "accepted", { message: laptop }, opened)).toBe("saved");
      expect(await stored()).toEqual({ accepted: laptop });

      // A second exec, whose page loaded before that save.
      expect(await changeEventEmail(db, event.id, "accepted", { message: charger }, opened)).toBe("conflict");
      expect(await stored()).toEqual({ accepted: laptop });
      // Another email doesn't conflict, and the first exec's retry succeeds.
      expect(await changeEventEmail(db, event.id, "rejected", { message: charger })).toBe("saved");
      expect(await changeEventEmail(db, event.id, "accepted", { message: laptop }, opened)).toBe("saved");

      expect(await changeEventEmail(db, event.id, "accepted", { message: null })).toBe("saved");
      expect(await stored()).toEqual({ accepted: null, rejected: charger });
    }));

  it("keeps the other emails' messages in their own settings", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toBeNull();
      expect(await changeEventEmail(db, event.id, "registration_confirmed", { message: laptop })).toBe("saved");
      expect(await changeEventEmail(db, event.id, "event_reminder", { message: charger })).toBe("saved");
      expect(await fetchEventEmailSettings(db, event.id)).toMatchObject({
        messages: { registration_confirmed: laptop, event_reminder: charger },
        switched_off: [],
      });
      expect(await fetchEventApplicationSettings(db, event.id)).toBeNull();
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toEqual(laptop);
      expect(await changeEventEmail(db, event.id, "registration_confirmed", { message: null })).toBe("saved");
      expect(await fetchEventEmailMessage(db, event.id, "registration_confirmed")).toBeNull();

      // Only the functions write, even for the service role.
      const write = await db.from("event_email_settings").update({ switched_off: [] }).eq("event_id", event.id);
      expect(write.error?.code).toBe("42501");
    }));

  it("saves the switch, times and message together, or none of them", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft", reminder_schedule: "1d" });
      const opened = await loadEventEmail(db, event.id, "event_reminder");
      expect(await changeEventEmail(db, event.id, "event_reminder", { times: ["1w", "2h"], message: laptop })).toBe("saved");
      const saved = await loadEventEmail(db, event.id, "event_reminder");
      expect(saved).toMatchObject({ enabled: true, message: laptop, reminder: { times: ["1w", "2h"] } });

      expect(await changeEventEmail(db, event.id, "event_reminder", { enabled: false, message: charger }, opened)).toBe("conflict");
      expect(await loadEventEmail(db, event.id, "event_reminder")).toEqual(saved);
      await expect(changeEventEmail(db, event.id, "event_reminder", { times: [], message: charger })).rejects.toBeTruthy();
      expect(await loadEventEmail(db, event.id, "event_reminder")).toEqual(saved);

      // Two saves at once from the same page: one wins, whole.
      const outcomes = await Promise.all([
        changeEventEmail(db, event.id, "event_reminder", { enabled: false, message: charger }, saved),
        changeEventEmail(db, event.id, "event_reminder", { times: ["3d"], message: null }, saved),
      ]);
      expect([...outcomes].sort()).toEqual(["conflict", "saved"]);
      expect(await loadEventEmail(db, event.id, "event_reminder")).toMatchObject(
        outcomes[0] === "saved" ? { enabled: false, message: charger, reminder: { times: ["1w", "2h"] } } : { enabled: true, message: null, reminder: { times: ["3d"] } }
      );
    }));

  it("reaches emails not sent yet, and a blank one sends the standard email", () =>
    withFixtures(async (fixtures) => {
      const event = await sendingEvent(fixtures, 2);
      const claim = async () => (await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] }))[0];
      await changeEventEmail(db, event.id, "rejected", { message: laptop });
      expect((await claim()).message).toEqual(laptop);
      await changeEventEmail(db, event.id, "rejected", { message: null });
      expect((await claim()).message).toBeNull();
      // The release time set beside the messages is untouched.
      expect((await fetchEventApplicationSettings(db, event.id))?.decisions_release_at).not.toBeNull();
    }));

  it("refuses every email once the event is over or gone", () =>
    withFixtures(async (fixtures) => {
      const ended = await fixtures.createEvent({ status: "active", starts_at: at(-3 * hour), ends_at: at(-hour) });
      const canceled = await fixtures.createEvent({ slug: `canceled-${fixtures.tag}`, status: "active" });
      await cancelEvent(db, canceled.id, null, randomUUID());
      for (const id of [ended.id, canceled.id, randomUUID()]) {
        for (const email of ["accepted", "received", "event_reminder"] as const) {
          expect(await saveEventEmail(db, id, email, { enabled: true, times: ["2h"], message: laptop }, null)).toBe("locked");
        }
      }
    }));

  it.each(["accepted", "registration_confirmed", "refund_issued"] as const)("refuses to switch off %s", (email) =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      const off = saveEventEmail(db, event.id, email as "accepted", { enabled: false, message: null }, { enabled: true, message: null });
      await expect(off).rejects.toMatchObject({ hint: "EMAIL_ALWAYS_ON" });
      expect(await fetchEventEmailSettings(db, event.id)).toBeNull();
    }));
});

describe("switching an email off and on", () => {
  type Status = "submitted" | "accepted" | "waitlisted" | "rejected";
  async function applicationEvent(fixtures: Fixtures, releaseAt: string | null) {
    const event = await fixtures.createEvent({
      status: "active", requires_application: true, starts_at: at(240 * hour), ends_at: at(242 * hour),
      registration_opens_at: at(-96 * hour), registration_closes_at: at(-hour),
    });
    const settings = await db.from("event_application_settings").insert({ event_id: event.id, decisions_release_at: releaseAt });
    if (settings.error) throw settings.error;
    return event;
  }
  async function applicant(fixtures: Fixtures, eventId: string, status: Status, offer = status === "accepted" ? at(120 * hour) : null) {
    const user = await fixtures.createUser();
    const { data, error } = await db.from("event_applications")
      .insert({ event_id: eventId, user_id: user.id, status, submitted_at: at(-72 * hour), offer_expires_at: offer }).select("id").single();
    if (error) throw error;
    return data.id;
  }
  const update = async (id: string, values: { status?: Status; offer_expires_at?: string }) => {
    const { error } = await db.from("event_applications").update(values).eq("id", id);
    if (error) throw error;
  };
  const due = async (eventId: string) =>
    (await claimApplicationEmails(db, 25, { dailyCap: null, eventIds: [eventId] })).map((row) => [row.kind, row.applicationId]);
  const set = (eventId: string, email: "waitlisted" | "rejected" | "offer_reminder", enabled: boolean) =>
    changeEventEmail(db, eventId, email, { enabled });

  it.each(["waitlisted", "rejected"] as const)("never sends the %s backlog, tried before or not", (email) =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, at(-hour));
      const tried = await applicant(fixtures, event.id, email);
      const [claimed] = await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] });
      expect(claimed.applicationId).toBe(tried);
      await completeApplicationEmail(db, claimed.deliveryId, { sent: false, errorCode: "daily_quota_exceeded" });
      const counts = async () => (await fetchEventEmailStatus(db, event.id))[email];
      expect(await counts()).toEqual({ sent: 0, waiting: 1, failed: 0 });

      expect(await set(event.id, email, false)).toBe("saved");
      await applicant(fixtures, event.id, email);
      expect(await due(event.id)).toEqual([]);
      expect(await counts()).toEqual({ sent: 0, waiting: 0, failed: 0 });

      expect(await set(event.id, email, true)).toBe("saved");
      expect(await due(event.id)).toEqual([]);
      const after = await applicant(fixtures, event.id, email);
      expect(await counts()).toEqual({ sent: 0, waiting: 1, failed: 0 });
      // A message saved later doesn't count as switching it on.
      await changeEventEmail(db, event.id, email, { message: laptop });
      expect(await due(event.id)).toEqual([[email, after]]);
    }));

  it("sends on release when it was off and on again before", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, at(48 * hour));
      const id = await applicant(fixtures, event.id, "rejected");
      await set(event.id, "rejected", false);
      await set(event.id, "rejected", true);
      expect(await due(event.id)).toEqual([]);
      const { error } = await db.from("event_application_settings").update({ decisions_release_at: at(-1000) }).eq("event_id", event.id);
      if (error) throw error;
      expect(await due(event.id)).toEqual([["rejected", id]]);
    }));

  it("still sends the next email to someone who moved on from an unsent one", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, at(-hour));
      await set(event.id, "waitlisted", false);
      const id = await applicant(fixtures, event.id, "waitlisted");
      expect(await due(event.id)).toEqual([]);
      await update(id, { status: "accepted", offer_expires_at: at(120 * hour) });
      expect(await due(event.id)).toEqual([["accepted", id]]);
    }));

  it("switches Confirm your spot, whose reminder is new again with a new deadline", () =>
    withFixtures(async (fixtures) => {
      const event = await applicationEvent(fixtures, at(-hour));
      const id = await applicant(fixtures, event.id, "accepted");
      const [accepted] = await claimApplicationEmails(db, 1, { dailyCap: null, eventIds: [event.id] });
      await completeApplicationEmail(db, accepted.deliveryId, { sent: true });
      // Sent just now, so a deadline 24 hours from now is the first with a reminder.
      const soon = () => at(24 * hour + 1200);
      const pass = () => new Promise((resolve) => setTimeout(resolve, 2500));

      await set(event.id, "offer_reminder", false);
      await update(id, { offer_expires_at: soon() });
      await pass();
      expect(await due(event.id)).toEqual([]);
      await set(event.id, "offer_reminder", true);
      expect(await due(event.id)).toEqual([]);
      await update(id, { offer_expires_at: soon() });
      await pass();
      expect(await due(event.id)).toEqual([["offer_reminder", id]]);
    }));

  it("keeps older code's Application received switch working, by the same rule", () =>
    withFixtures(async (fixtures) => {
      const event = await fixtures.createEvent({ status: "draft" });
      const saveOld = async (enabled: boolean, expected: boolean) =>
        (await db.rpc("save_event_application_received", { p_event_id: event.id, p_enabled: enabled, p_expected: expected })).data;
      expect(await saveOld(false, true)).toBe(true);
      expect(await saveOld(false, true)).toBe(true);
      expect(await saveOld(true, true)).toBe(false);
      expect(await loadEventEmail(db, event.id, "received")).toMatchObject({ enabled: false });
      expect(await fetchEventEmailSettings(db, event.id)).toMatchObject({ application_received_enabled: false });
      expect(await saveOld(true, false)).toBe(true);
      expect(await fetchEventEmailSettings(db, event.id)).toMatchObject({ application_received_enabled: true, switched_off: [] });
      // And its message saves.
      const message = await db.rpc("save_event_email_message", { p_event_id: event.id, p_email: "received", p_message: json(laptop), p_expected: null });
      expect(message.data).toBe(true);
      const decision = await db.rpc("save_event_decision_message", { p_event_id: event.id, p_kind: "accepted", p_message: json(laptop), p_expected: null });
      expect(decision.data).toBe(true);
      expect(await loadEventEmail(db, event.id, "accepted")).toMatchObject({ message: laptop });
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
    await changeEventEmail(db, event.id, "accepted", { message: laptop });
    await changeEventEmail(db, event.id, "event_reminder", { times: ["1d", "2h"] });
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
