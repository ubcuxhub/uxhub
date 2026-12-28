/**
 * PostgREST puts an `.in()` filter in the URL, which the gateway limits to a
 * few hundred UUIDs, and caps the rows of one response.
 */
const BATCH_SIZE = 100;
const CONCURRENT_BATCHES = 5;

/** The rows `fetchBatch` finds for `ids`, asked for a batch at a time, in no promised order. */
export async function fetchInBatches<Row>(
  ids: readonly string[],
  fetchBatch: (batch: string[]) => Promise<Row[]>
): Promise<Row[]> {
  const batches: string[][] = [];
  for (let from = 0; from < ids.length; from += BATCH_SIZE) {
    batches.push(ids.slice(from, from + BATCH_SIZE));
  }
  const rows: Row[] = [];
  for (let from = 0; from < batches.length; from += CONCURRENT_BATCHES) {
    const found = await Promise.all(batches.slice(from, from + CONCURRENT_BATCHES).map(fetchBatch));
    for (const batch of found) rows.push(...batch);
  }
  return rows;
}

/** `rows` in the order of `ids`. An id without a row is skipped, as is a row not asked for. */
export function inIdOrder<Row>(
  ids: readonly string[],
  rows: readonly Row[],
  idOf: (row: Row) => string
): Row[] {
  const byId = new Map(rows.map((row) => [idOf(row), row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
