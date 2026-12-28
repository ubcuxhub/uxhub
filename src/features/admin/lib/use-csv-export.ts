"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import type { CsvExportRequest } from "./csv-export/request";

/** The name the server gave the file, which holds its date. */
function filenameOf(response: Response): string {
  return /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "export.csv";
}

/**
 * Downloads a table's rows as CSV from `endpoint` (`respondWithCsv`), one
 * download at a time, with progress, success and retry toasts. `noun` names
 * the rows in them: "users". Leaving the page cancels it.
 */
export function useCsvExport(endpoint: string, noun: string) {
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const toastId = useRef<string | number | undefined>(undefined);
  useEffect(() => () => {
    active.current?.abort();
    if (toastId.current !== undefined) toast.dismiss(toastId.current);
  }, []);

  async function download(ids: string[]) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    // A fresh ID keeps the toast retry button's dismissal from hiding progress.
    toastId.current = toast("Preparing CSV…", { duration: Infinity });
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids } satisfies CsvExportRequest),
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv")) throw new Error("Export unavailable");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filenameOf(response);
      try {
        document.body.append(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      toast.success("CSV download started", { id: toastId.current });
    } catch {
      if (!controller.signal.aborted) toast.error(`Couldn’t export ${noun}`, {
        id: toastId.current,
        description: "Check your connection and admin access, then try again.",
        action: { label: "Try again", onClick: () => { void download(ids); } },
      });
    } finally {
      if (!controller.signal.aborted) { active.current = null; setPending(false); }
    }
  }
  return { pending, download };
}
