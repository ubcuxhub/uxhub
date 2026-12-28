import { expect, it, vi } from "vitest";
import { fetchInBatches, inIdOrder } from "./by-ids";

const ids = Array.from({ length: 1234 }, (_, i) => `id-${i}`);

it("asks for every id once, 100 at a time", async () => {
  const fetchBatch = vi.fn(async (batch: string[]) => batch.map((id) => ({ id })));
  const rows = await fetchInBatches(ids, fetchBatch);
  expect(fetchBatch).toHaveBeenCalledTimes(13);
  expect(Math.max(...fetchBatch.mock.calls.map(([batch]) => batch.length))).toBe(100);
  expect(rows.map((row) => row.id)).toEqual(ids);
});
it("fails as a whole when one batch fails, and asks for nothing without ids", async () => {
  await expect(fetchInBatches(ids, async (batch) => {
    if (batch.includes("id-700")) throw new Error("offline");
    return batch;
  })).rejects.toThrow("offline");
  const fetchBatch = vi.fn(async () => []);
  expect(await fetchInBatches([], fetchBatch)).toEqual([]);
  expect(fetchBatch).not.toHaveBeenCalled();
});
it("orders rows by the ids, skipping missing ids and rows not asked for", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "extra" }];
  expect(inIdOrder(["b", "gone", "a"], rows, (row) => row.id)).toEqual([{ id: "b" }, { id: "a" }]);
});
