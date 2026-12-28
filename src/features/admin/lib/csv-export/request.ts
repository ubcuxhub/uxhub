import { isUuid } from "@/lib/uuid";

/** More rows than any admin table holds, and few enough to look up in one request. */
export const MAX_EXPORT_ROWS = 10_000;

/** What a table's export button posts: the rows on screen, in their order. */
export interface CsvExportRequest {
  ids: string[];
}

/**
 * The body's row ids, each once and in order, or null when it isn't a list of
 * 1 to `MAX_EXPORT_ROWS` UUIDs. Lower case, as Postgres returns them.
 */
export function parseCsvExportRequest(body: unknown): CsvExportRequest | null {
  const ids = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_EXPORT_ROWS) return null;
  if (!ids.every((id): id is string => typeof id === "string" && isUuid(id))) return null;
  return { ids: [...new Set(ids.map((id) => id.toLowerCase()))] };
}
