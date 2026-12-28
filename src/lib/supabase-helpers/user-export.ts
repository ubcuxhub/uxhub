import type { DbClient } from "./types";
import { TABLES } from "./tables";
import { assertAdminClient } from "./admin-access";
import { fetchMembershipTermEndsAt } from "./app-settings";
import { fetchInBatches, inIdOrder } from "./by-ids";
import { getEffectiveMembershipExpiry } from "@/features/memberships/lib/expiry";
import { formatUserName } from "@/lib/user-name";

/** The accounts `ids` names, in that order, with only the columns an export may show. */
export async function fetchUserExport(db: DbClient, ids: readonly string[]): Promise<UserExportRecord[]> {
  await assertAdminClient(db);
  const termEndsAt = await fetchMembershipTermEndsAt(db);
  const rows = await fetchInBatches(ids, async (batch) => {
    const { data, error } = await db.from(TABLES.userInfo)
      .select("id, first_name, last_name, email, role_access, membership_type_id, membership_expires_at, faculty, major, school_institution, year, created_at, membership_types!membership_type_id(name)")
      .is("deleted_at", null)
      .in("id", batch);
    if (error) throw error;
    return data;
  });
  return inIdOrder(ids, rows, (row) => row.id).map((row) => ({
    name: formatUserName(row),
    email: row.email,
    role: row.role_access,
    membershipType: row.membership_types?.name ?? null,
    membershipExpiry: getEffectiveMembershipExpiry(row, termEndsAt),
    faculty: row.faculty,
    major: row.major,
    school: row.school_institution,
    studyYear: row.year,
    createdAt: row.created_at,
  }));
}

export interface UserExportRecord {
  name: string;
  email: string;
  role: string;
  membershipType: string | null;
  membershipExpiry: string | null;
  faculty: string | null;
  major: string | null;
  school: string | null;
  studyYear: string | null;
  createdAt: string | null;
}
