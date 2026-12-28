import { assertAdminClient } from "./admin-access";
import { fetchInBatches, inIdOrder } from "./by-ids";
import { fetchEventTeamsOverview } from "./event-teams";
import { fetchItemCheckInSnapshot } from "./item-check-in";
import { TABLES } from "./tables";
import type { DbClient } from "./types";

/** One member of one team. A team without members has one, with no name or email. */
export interface TeamExportRecord {
  team: string;
  name: string | null;
  email: string | null;
}

/**
 * The members of the teams `teamIds` names, teams in that order and members as
 * the Teams table lists them. The ids are only picked out of the event's own
 * teams, so another event's team is skipped. Invites are never read.
 */
export async function fetchTeamExport(
  supabase: DbClient,
  eventId: string,
  teamIds: readonly string[]
): Promise<TeamExportRecord[]> {
  await assertAdminClient(supabase);
  const overview = await fetchEventTeamsOverview(supabase, eventId);
  const teams = inIdOrder(teamIds, overview?.teams ?? [], (team) => team.id);

  const users = await fetchInBatches(
    [...new Set(teams.flatMap((team) => team.members.map((member) => member.userId)))],
    async (batch) => {
      const { data, error } = await supabase.from(TABLES.userInfo).select("id, email").in("id", batch);
      if (error) throw error;
      return data;
    }
  );
  const emails = new Map(users.map((user) => [user.id, user.email]));

  return teams.flatMap((team): TeamExportRecord[] =>
    team.members.length === 0
      ? [{ team: team.name, name: null, email: null }]
      : team.members.map((member) => ({
          team: team.name,
          name: member.name,
          email: emails.get(member.userId) ?? null,
        }))
  );
}

export interface AttendeeExportRecord {
  name: string;
  email: string;
  /** When they checked in to the item, or null. */
  checkedInAt: string | null;
}

/**
 * The attendees `ticketIds` names, in that order, with their check-in to one
 * agenda item, read as the check-in page reads them; null when the event has no
 * such check-in item. The ids are only picked out of the event's own tickets,
 * so another event's ticket is skipped. Only reads: nobody's check-in changes.
 */
export async function fetchAttendeeExport(
  supabase: DbClient,
  eventId: string,
  itemId: string,
  ticketIds: readonly string[]
): Promise<{ itemLabel: string; attendees: AttendeeExportRecord[] } | null> {
  await assertAdminClient(supabase);
  const snapshot = await fetchItemCheckInSnapshot(supabase, eventId, itemId);
  const item = snapshot.items.find((candidate) => candidate.id === itemId);
  if (!item) return null;

  const checkedInAt = new Map(snapshot.attendance.map((row) => [row.ticketId, row.checkedInAt]));
  return {
    itemLabel: item.label,
    attendees: inIdOrder(ticketIds, snapshot.attendees, (attendee) => attendee.id).map((attendee) => ({
      name: attendee.user_name,
      email: attendee.user_email,
      checkedInAt: checkedInAt.get(attendee.id) ?? null,
    })),
  };
}
