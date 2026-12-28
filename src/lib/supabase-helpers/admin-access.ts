import type { DbClient } from "./types";

/**
 * Throws unless the database sees the client's user as an admin. RLS answers
 * anyone else with fewer rows rather than an error, which an export would pass
 * off as the whole list.
 */
export async function assertAdminClient(db: DbClient): Promise<void> {
  const { data, error } = await db.rpc("is_admin");
  if (error) throw error;
  if (!data) throw Object.assign(new Error("Admin access required"), { code: "42501" });
}
