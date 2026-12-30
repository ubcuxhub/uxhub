import { formatEventDate, formatEventTime } from "@/lib/date";
import { decisionsReleased } from "./application-review";

/**
 * Whether an event's decisions have reached applicants, worked out once on the
 * server so every number on the page reads the same.
 */
export interface DecisionRelease {
  released: boolean;
  /** When decisions are released, if a date is set. */
  releaseAt: string | null;
}

export function decisionRelease(
  decisionsReleaseAt: string | null | undefined,
  now: Date = new Date()
): DecisionRelease {
  return {
    released: decisionsReleased(decisionsReleaseAt, now),
    releaseAt: decisionsReleaseAt ?? null,
  };
}

/*
 * What admin screens call accepted applications that hold a seat without a
 * ticket. They're "offers out" only once applicants have been told; until the
 * release they're accepted, and nobody outside UX Hub execs knows.
 */

/** The Applications tab's stat box: its label, and the line under the number. */
export function offersStat(release: DecisionRelease): { label: string; detail?: string } {
  if (release.released) return { label: "Offers out" };
  const { releaseAt } = release;
  const when = releaseAt
    ? ` · ${formatEventDate(releaseAt, { month: "short", year: undefined })}, ${formatEventTime(releaseAt)}`
    : "";
  return { label: "Accepted", detail: `Not released yet${when}` };
}

/**
 * The registrations card's row. Not "Accepted": the card's Applications
 * breakdown already has an Accepted row, which counts every acceptance.
 */
export function heldOffersLabel({ released }: DecisionRelease): string {
  return released ? "Offers out" : "Offers not released";
}

/** Inside a sentence: "8 offers out", or "8 accepted (not released)". */
export function describeHeldOffers(count: number, { released }: DecisionRelease): string {
  if (!released) return `${count} accepted (not released)`;
  return `${count} ${count === 1 ? "offer" : "offers"} out`;
}
