"use client";

import { Download } from "lucide-react";

import { formatRowCount, type TableRowCountValue } from "@/components/shared/TableToolbar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCsvExport } from "../lib/use-csv-export";

interface ExportCsvButtonProps {
  /** The table's export route, which answers through `respondWithCsv`. */
  endpoint: string;
  /** Every row the search and filters leave, on all pages, in the order shown. */
  ids: string[];
  /** The table's row count, for the tooltip: "Export 38 of 142 users". */
  count: Omit<TableRowCountValue, "range">;
}

/**
 * "Export CSV", beside "Sort and filter" in a table's toolbar (§3.16). Exports
 * what the table lists. Only the icon shows on phones.
 */
export function ExportCsvButton({ endpoint, ids, count }: ExportCsvButtonProps) {
  const { pending, download } = useCsvExport(endpoint, count.noun.other);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          className="max-sm:w-11 max-sm:px-0"
          loading={pending}
          disabled={ids.length === 0}
          onClick={() => void download(ids)}
        >
          <Download aria-hidden />
          <span className="max-sm:sr-only">Export CSV</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Export {formatRowCount(count)}</TooltipContent>
    </Tooltip>
  );
}
