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
  /** While the list can't be trusted, such as during a reload. Always so with no `ids`. */
  disabled?: boolean;
}

/**
 * "Export CSV", beside "Sort and filter" in a table's toolbar, or beside the
 * search field of a list without one (§3.16). Exports what is listed. Only the
 * icon shows on phones.
 */
export function ExportCsvButton({ endpoint, ids, count, disabled = false }: ExportCsvButtonProps) {
  const { pending, download } = useCsvExport(endpoint, count.noun.other);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          // As tall as a search field beside it, in either density.
          className="max-sm:w-11 max-sm:px-0 sm:h-(--size-control)"
          loading={pending}
          disabled={disabled || ids.length === 0}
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
