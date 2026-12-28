import "server-only";

import { loadCurrentUser } from "@/lib/auth/current-user";
import { hasAdminAccess } from "@/lib/auth/roles";
import { toCsv, type CsvColumn } from "@/lib/csv";
import { pacificDate } from "@/lib/date";
import { errorFields, log } from "@/lib/log";
import type { DbClient } from "@/lib/supabase-helpers/types";
import { createClient } from "@/lib/supabase/server";

import { parseCsvExportRequest } from "./request";

const privateHeaders = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status, headers: privateHeaders });

interface CsvExportFile<Row> {
  /** The file name without its date and extension. Letters, digits and dashes only. */
  name: string;
  columns: readonly CsvColumn<Row>[];
  rows: readonly Row[];
}

/**
 * Answers a table's "Export CSV" (`ExportCsvButton`). Checks admin access and
 * the posted ids, then sends what `load` returns as a dated file. `load` reads
 * with the admin's own client, so RLS applies, and returns null for a 404. A
 * new table needs a route that calls this with its fetch and column list.
 */
export async function respondWithCsv<Row>(
  request: Request,
  { noun, failureEvent, load }: {
    /** What is exported, for the error messages: "users". */
    noun: string;
    /** The log event for an unexpected failure. */
    failureEvent: string;
    load: (db: DbClient, ids: string[]) => Promise<CsvExportFile<Row> | null>;
  },
): Promise<Response> {
  try {
    // Route handlers answer with HTTP errors rather than the guards' redirects.
    const current = await loadCurrentUser();
    if (current.status !== "authenticated") {
      return refuse(current.status === "error" ? 503 : 401, `Sign in again to export ${noun}.`);
    }
    if (!hasAdminAccess(current.user.role_access)) return refuse(403, "Admin access required.");

    const body = parseCsvExportRequest(await request.json().catch(() => null));
    if (!body) return refuse(400, "Reload the page and try the export again.");

    const file = await load(await createClient(), body.ids);
    if (!file) return refuse(404, `Couldn’t find those ${noun}.`);
    const filename = `${file.name}-${pacificDate(new Date().toISOString())}.csv`;
    return new Response(toCsv(file.columns, file.rows), { headers: {
      ...privateHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    } });
  } catch (error) {
    log.error(failureEvent, errorFields(error));
    return refuse(500, `Couldn’t export ${noun}. Try again.`);
  }
}
