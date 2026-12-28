import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientAs, withFixtures } from "@/test/integration";
import { fetchAdminEventTableRows, fetchEventExport } from "./admin-events";
import { fetchEventById } from "./events";

const hour = 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

describe("event export", () => {
  it("denies basic and anonymous database callers", () => withFixtures(async (f) => {
    const event = await f.createEvent();
    const basic = await f.createUser();
    for (const db of [clientAs(basic), clientAs(null)]) await expect(fetchEventExport(db, [event.id])).rejects.toMatchObject({ code: "42501" });
  }));
  it("returns the table's own rows in the order asked, skipping unknown events", () => withFixtures(async (f) => {
    const admin = await f.createUser({ role_access: "admin" });
    const [going, applying, drafting] = [await f.createUser(), await f.createUser(), await f.createUser()];
    const open = await f.createEvent({
      status: "active", requires_application: true, registration_opens_at: at(-hour), registration_closes_at: at(hour),
    });
    const draft = await f.createEvent({ slug: `integration-draft-${f.tag}`, status: "draft" });
    const ticket = await f.supabase.from("event_tickets").insert({ event_id: open.id, user_id: going.id });
    if (ticket.error) throw ticket.error;
    const applications = await f.supabase.from("event_applications").insert([
      { event_id: open.id, user_id: applying.id, status: "submitted" },
      { event_id: open.id, user_id: drafting.id, status: "draft" },
    ]);
    if (applications.error) throw applications.error;

    const db = clientAs(admin);
    const now = new Date();
    const rows = await fetchEventExport(db, [draft.id, randomUUID(), open.id], now);
    expect(rows.map((row) => row.event.id)).toEqual([draft.id, open.id]);
    expect(rows[1]).toMatchObject({ registrationCount: 1, registrationOpen: true, applicationsToReview: 1 });
    expect(rows[0]).toMatchObject({ registrationCount: 0, registrationOpen: false, applicationsToReview: 0 });
    const listed = [(await fetchEventById(db, draft.id))!, (await fetchEventById(db, open.id))!];
    expect(rows).toEqual(await fetchAdminEventTableRows(db, listed, now));
  }));
});
