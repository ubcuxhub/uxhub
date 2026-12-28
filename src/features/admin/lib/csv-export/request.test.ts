import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_EXPORT_ROWS, parseCsvExportRequest } from "./request";

const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("parseCsvExportRequest", () => {
  it("keeps the order, drops repeats in either case, and ignores other fields", () => {
    expect(parseCsvExportRequest({ ids: [b, a, b.toUpperCase()], all: true })).toEqual({ ids: [b, a] });
  });
  it.each([
    ["no body", null], ["text", "ids"], ["no ids", {}], ["one id", { ids: a }], ["an empty list", { ids: [] }],
    ["a bad id", { ids: [a, "1) or true"] }], ["a non-string", { ids: [a, 7] }],
  ])("rejects %s", (_, body) => expect(parseCsvExportRequest(body)).toBeNull());
  it("takes up to the maximum", () => {
    const ids = Array.from({ length: MAX_EXPORT_ROWS + 1 }, () => randomUUID());
    expect(parseCsvExportRequest({ ids })).toBeNull();
    expect(parseCsvExportRequest({ ids: ids.slice(1) })?.ids).toHaveLength(MAX_EXPORT_ROWS);
  });
});
