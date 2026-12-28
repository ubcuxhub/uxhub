import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ATTENDEE_COLUMNS, TEAM_MEMBER_COLUMNS } from "@/features/admin/lib/csv-export/columns";
import { toCsv } from "@/lib/csv";
import { clientAs, withFixtures, type Fixtures } from "@/test/integration";
import { fetchAttendeeExport, fetchTeamExport } from "./roster-export";

async function rows<T>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw error;
  return data as T;
}

async function people(f: Fixtures, names: string[]) {
  const users = [];
  for (const first_name of names) users.push(await f.createUser({ first_name, last_name: "Lee" }));
  return users;
}

describe("team export", () => {
  async function setup(f: Fixtures) {
    const db = f.supabase;
    const event = await f.createEvent({ teams_enabled: true, max_team_size: 3 });
    const other = await f.createEvent({ teams_enabled: true, slug: `integration-other-${f.tag}` });
    const [ana, bo, cy] = await people(f, ["Ana", "Bo", "Cy"]);
    await rows(db.from("event_tickets").insert([
      ...[ana, bo, cy].map((user) => ({ event_id: event.id, user_id: user.id })), { event_id: other.id, user_id: cy.id },
    ]).select("id"));
    const teams = await rows(db.from("teams").insert([
      { event_id: event.id, name: "Pair", owner_id: bo.id },
      { event_id: event.id, name: null, owner_id: cy.id },
      { event_id: event.id, name: "Empty", owner_id: null },
      { event_id: other.id, name: "Elsewhere", owner_id: cy.id },
    ]).select("id, name, invite_code"));
    const team = (name: string | null) => teams.find((candidate) => candidate.name === name)!;
    await rows(db.from("team_members").insert([
      { event_id: event.id, team_id: team("Pair").id, user_id: ana.id, joined_at: "2026-01-01T00:00:00Z" },
      { event_id: event.id, team_id: team("Pair").id, user_id: bo.id, joined_at: "2026-01-02T00:00:00Z" },
      { event_id: event.id, team_id: team(null).id, user_id: cy.id, joined_at: "2026-01-03T00:00:00Z" },
      { event_id: other.id, team_id: team("Elsewhere").id, user_id: cy.id, joined_at: "2026-01-03T00:00:00Z" },
    ]).select("team_id"));
    return { event, teams, team, ana, bo, cy };
  }

  it("lists members in the table's order, keeps an empty team and skips other events' teams", () => withFixtures(async (f) => {
    const { event, teams, team, ana, bo, cy } = await setup(f);
    const admin = await f.createUser({ role_access: "admin" });
    const members = await fetchTeamExport(clientAs(admin), event.id, [
      team("Empty").id, team("Elsewhere").id, randomUUID(), team(null).id, team("Pair").id,
    ]);
    expect(members).toEqual([
      { team: "Empty", name: null, email: null },
      { team: "Cy's team", name: "Cy Lee", email: cy.email },
      { team: "Pair", name: "Bo Lee", email: bo.email },
      { team: "Pair", name: "Ana Lee", email: ana.email },
    ]);
    const csv = toCsv(TEAM_MEMBER_COLUMNS, members);
    for (const { invite_code } of teams) expect(csv).not.toContain(invite_code);
  }));

  it("denies basic and anonymous database callers", () => withFixtures(async (f) => {
    const { event, team, ana } = await setup(f);
    for (const db of [clientAs(ana), clientAs(null)])
      await expect(fetchTeamExport(db, event.id, [team("Pair").id])).rejects.toMatchObject({ code: "42501" });
  }));
});

describe("attendee export", () => {
  async function setup(f: Fixtures) {
    const db = f.supabase;
    const event = await f.createEvent();
    const other = await f.createEvent({ slug: `integration-other-${f.tag}` });
    const [ana, bo] = await people(f, ["Ana", "Bo"]);
    const days = await rows(db.from("event_agenda_days").insert(
      [event, other].map(({ id }) => ({ event_id: id, date: "2026-01-01", title: "Day" })),
    ).select("id, event_id"));
    const dayOf = (eventId: string) => days.find((day) => day.event_id === eventId)!.id;
    const time = { start_time: "10:00", end_time: "11:00", starts_at: "2026-01-01T18:00:00Z", ends_at: "2026-01-01T19:00:00Z" };
    const items = await rows(db.from("event_agenda_items").insert([
      { ...time, event_agenda_day_id: dayOf(event.id), title: "Doors", check_in: true },
      { ...time, event_agenda_day_id: dayOf(event.id), title: "Lunch", check_in: true },
      { ...time, event_agenda_day_id: dayOf(event.id), title: "Talk", check_in: false },
      { ...time, event_agenda_day_id: dayOf(other.id), title: "Elsewhere", check_in: true },
    ]).select("id, title"));
    const item = (title: string) => items.find((candidate) => candidate.title === title)!.id;
    const sessions = await rows(db.from("check_in_sessions").insert(["Doors", "Lunch"].map((name) => ({
      event_id: event.id, agenda_item_id: item(name), name, start_time: time.starts_at, end_time: time.ends_at,
    }))).select("id, name"));
    const session = (name: string) => sessions.find((candidate) => candidate.name === name)!.id;
    const tickets = await rows(db.from("event_tickets").insert([
      { event_id: event.id, user_id: ana.id }, { event_id: event.id, user_id: bo.id }, { event_id: other.id, user_id: ana.id },
    ]).select("id, event_id, user_id, qr_token"));
    const ticket = (eventId: string, userId: string) => tickets.find((row) => row.event_id === eventId && row.user_id === userId)!.id;
    const [anaTicket, boTicket, foreignTicket] = [ticket(event.id, ana.id), ticket(event.id, bo.id), ticket(other.id, ana.id)];
    await rows(db.from("check_ins").insert([
      { ticket_id: anaTicket, check_in_session_id: session("Doors"), checked_in_at: "2026-01-01T18:05:00Z" },
      { ticket_id: boTicket, check_in_session_id: session("Lunch"), checked_in_at: "2026-01-01T20:05:00Z" },
    ]).select("id"));
    return { event, item, ana, bo, anaTicket, boTicket, foreignTicket, tickets };
  }

  it("gives each posted ticket's check-in to the chosen item, and changes none", () => withFixtures(async (f) => {
    const x = await setup(f);
    const db = clientAs(await f.createUser({ role_access: "admin" }));
    const checkIns = () => rows(f.supabase.from("check_ins").select().in("ticket_id", x.tickets.map((ticket) => ticket.id)).order("id"));
    const before = await checkIns();
    const ids = [x.boTicket, x.foreignTicket, randomUUID(), x.anaTicket];

    const doors = await fetchAttendeeExport(db, x.event.id, x.item("Doors"), ids);
    expect(doors?.itemLabel).toBe("Doors");
    expect(doors?.attendees.map((row) => [row.name, row.email, row.checkedInAt && Date.parse(row.checkedInAt)])).toEqual([
      ["Bo Lee", x.bo.email, null],
      ["Ana Lee", x.ana.email, Date.parse("2026-01-01T18:05:00Z")],
    ]);
    const lunch = await fetchAttendeeExport(db, x.event.id, x.item("Lunch"), ids);
    expect(lunch?.attendees.map((row) => row.checkedInAt !== null)).toEqual([true, false]);

    const csv = toCsv(ATTENDEE_COLUMNS, doors!.attendees);
    for (const ticket of x.tickets) {
      expect(csv).not.toContain(ticket.id);
      expect(csv).not.toContain(ticket.qr_token);
    }
    expect(await checkIns()).toEqual(before);
  }));

  it("finds no item of another event, without check-in, or unknown", () => withFixtures(async (f) => {
    const x = await setup(f);
    const db = clientAs(await f.createUser({ role_access: "admin" }));
    for (const id of [x.item("Elsewhere"), x.item("Talk"), randomUUID()])
      expect(await fetchAttendeeExport(db, x.event.id, id, [x.anaTicket])).toBeNull();
  }));

  it("denies basic and anonymous database callers", () => withFixtures(async (f) => {
    const x = await setup(f);
    for (const db of [clientAs(x.ana), clientAs(null)])
      await expect(fetchAttendeeExport(db, x.event.id, x.item("Doors"), [x.anaTicket])).rejects.toMatchObject({ code: "42501" });
  }));
});
