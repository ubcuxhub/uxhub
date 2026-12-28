/** One column: its header and the cell it takes from a row. Empty for null. */
export interface CsvColumn<Row> {
  header: string;
  value: (row: Row) => string | number | null | undefined;
}

function cell(value: string | number | null | undefined) {
  let text = String(value ?? "");
  // Quoting alone does not stop spreadsheet formulas. Cover leading whitespace
  // and control characters too, while preserving ordinary values byte for byte.
  if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** Numbers repeated headers ("Why?", "Why? (2)"), so every column can be told apart. */
function uniqueHeaders(headers: readonly string[]): string[] {
  const used = new Set(headers);
  const seen = new Set<string>();
  return headers.map((header) => {
    let name = header;
    for (let n = 2; seen.has(name) || (name !== header && used.has(name)); n += 1) {
      name = `${header} (${n})`;
    }
    seen.add(name);
    return name;
  });
}

/** Rows as CSV text. Headers and cells are both safe to hold what a person typed. */
export function toCsv<Row>(columns: readonly CsvColumn<Row>[], rows: readonly Row[]): string {
  // UTF-8 BOM makes Unicode names readable in spreadsheet default imports.
  return "\ufeff" + [
    uniqueHeaders(columns.map((column) => column.header)).map(cell).join(","),
    ...rows.map((row) => columns.map((column) => cell(column.value(row))).join(",")),
  ].join("\r\n") + "\r\n";
}
