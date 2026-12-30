"use client";

import type { RefObject } from "react";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { priceChangeConsequences, type EventPriceChange } from "../lib/event-price-change";

/** Asks before a save changes the price of an event people already joined. */
export function EventPriceChangeDialog({ change, returnFocusRef, onConfirm, onCancel }: {
  /** The change waiting for an answer; the dialog is closed without one. */
  change: EventPriceChange | null;
  returnFocusRef: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={change !== null}
      onOpenChange={(open) => { if (!open) onCancel(); }}
      title="Change the ticket price?"
      description="The new price applies to everyone who checks out from now on."
      confirmLabel="Change price"
      cancelLabel="Keep editing"
      confirmVariant="default"
      returnFocusRef={returnFocusRef}
      onConfirm={onConfirm}
    >
      {change && (
        <ul className="list-disc space-y-2 pl-5 text-small">
          {priceChangeConsequences(change).map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
    </ConfirmDialog>
  );
}
