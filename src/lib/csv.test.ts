import { describe, expect, it } from "vitest";
import { toCsv, type CsvColumn } from "./csv";

type Row = { name: string | null; count?: number };
const columns: CsvColumn<Row>[] = [
  { header: "Name", value: (row) => row.name },
  { header: "Count", value: (row) => row.count },
];
const firstLine = (csv: string) => csv.split("\r\n")[0];

describe("toCsv", () => {
  it("starts with a BOM and writes the headers even without rows", () => {
    expect(toCsv(columns, [])).toBe('\ufeff"Name","Count"\r\n');
  });
  it("keeps Unicode, quotes commas, newlines and quotes, and leaves null empty but not 0", () => {
    expect(toCsv(columns, [{ name: 'Renée 王, "UX"\nResearch', count: 0 }, { name: null }]))
      .toBe('\ufeff"Name","Count"\r\n"Renée 王, ""UX""\nResearch","0"\r\n"",""\r\n');
  });
  it.each(["=1+1", "+SUM(A1)", "-1+2", "@SUM(A1)", "  =1", "\t=1", "\r=1", "\n=1", "\tplain", "\u0000=1"])(
    "neutralizes the formula or control prefix %j in cells and headers",
    (text) => {
      expect(toCsv(columns, [{ name: text }])).toContain(`"'${text}"`);
      expect(toCsv([{ header: text, value: () => "" }], [])).toBe(`\ufeff"'${text}"\r\n`);
    },
  );
  it("numbers repeated headers without taking a name another column has", () => {
    const headers = ["Why?", "Why? (2)", "Why?", "Email", "Why?"];
    expect(firstLine(toCsv(headers.map((header) => ({ header, value: () => "" })), [])))
      .toBe('\ufeff"Why?","Why? (2)","Why? (3)","Email","Why? (4)"');
  });
});
