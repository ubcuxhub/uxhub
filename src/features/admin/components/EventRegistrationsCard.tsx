"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";

import { DetailList, DetailRow } from "@/components/shared/DetailRow";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { EventApplicationStatusCounts } from "@/lib/supabase-helpers/event-applications";
import { cn } from "@/lib/utils";
import type { ApplicationReviewState } from "../lib/application-review";
import { ACCEPTED_REVIEW_STATES, reviewListHref } from "../lib/event-registrations";
import { heldOffersLabel, type DecisionRelease } from "../lib/offer-wording";

export interface EventRegistrationsCardProps {
  eventId: string;
  /** The event's capacity; null means no limit. */
  capacity: number | null;
  /** Tickets issued. */
  tickets: number;
  /**
   * Held offers: accepted applications whose offer hasn't lapsed and that have
   * no ticket yet (`fetchEventSeatCounts`). Each holds a seat.
   */
  heldOffers: number;
  /** Until decisions are released, held offers aren't called "Offers out". */
  release: DecisionRelease;
  /**
   * Seats nobody holds, tickets and held offers taken off
   * (`fetchEventSeatCounts`); null without a capacity.
   */
  seatsLeft: number | null;
  /** Ticket holders checked in to at least one agenda item. */
  checkedIn: number;
  /** Applications by status, for an event that takes them; leave out otherwise. */
  applications?: EventApplicationStatusCounts | null;
  /** On each card. */
  className?: string;
}

const plural = (value: number, one: string, many: string) =>
  `${value} ${value === 1 ? one : many}`;

// A label on the left, the number on the right, at every width.
const ROW = "grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto]";

/** `part` of `whole` as a whole percentage, 0 to 100. */
const percentOf = (part: number, whole: number) =>
  whole > 0 ? Math.min(100, Math.max(0, Math.round((part / whole) * 100))) : 0;

/**
 * How much of `total` is taken: `solid`, then `held` as a lighter band straight
 * after it, so on Registrations the filled length is what "spots left" is left
 * of. Each segment that counts anything shows at least a dot, so a single
 * offer on a big event is still visible. The held band tucks its rounded start
 * under the solid one's rounded end. The text above it says the same, so it is
 * hidden from screen readers unless it's given a `label`.
 */
function CountBar({
  total,
  solid,
  held = 0,
  label,
  valueText,
}: {
  total: number;
  solid: number;
  held?: number;
  label?: string;
  valueText?: string;
}) {
  const solidWidth = percentOf(solid, total);
  // What the held band adds on top of the solid one, capped at the total.
  const heldWidth = percentOf(solid + held, total) - solidWidth;
  const showSolid = solid > 0;
  const showHeld = held > 0 && solidWidth < 100;
  return (
    <div
      {...(label
        ? {
            role: "progressbar",
            "aria-label": label,
            "aria-valuemin": 0,
            "aria-valuemax": total,
            "aria-valuenow": solid,
            "aria-valuetext": valueText,
          }
        : { "aria-hidden": true })}
      className="flex h-2 overflow-hidden rounded-full bg-muted"
    >
      {showSolid ? (
        <div
          data-segment="solid"
          className="relative min-w-2 shrink-0 rounded-full bg-primary"
          style={{ width: `${solidWidth}%` }}
        />
      ) : null}
      {showHeld ? (
        <div
          data-segment="held"
          className={cn(
            // Stronger on dark, where the blue sits close to the track.
            "shrink-0 rounded-full bg-primary/30 dark:bg-primary/50",
            showSolid ? "-ml-2 min-w-4" : "min-w-2"
          )}
          style={{ width: showSolid ? `calc(${heldWidth}% + 0.5rem)` : `${heldWidth}%` }}
        />
      ) : null}
    </div>
  );
}

/** One application row: its count links to the review list on those chips. */
const APPLICATION_ROWS: readonly {
  label: string;
  /** What the count is, for the link's accessible name: "3 waitlisted". */
  noun: string;
  count: (counts: EventApplicationStatusCounts) => number;
  states: readonly ApplicationReviewState[];
}[] = [
  // Every acceptance: an open offer, a ticket (Going) or a lapsed offer, so
  // the three rows add up to the reviewed count.
  { label: "Accepted", noun: "accepted", count: (c) => c.accepted, states: ACCEPTED_REVIEW_STATES },
  { label: "Waitlisted", noun: "waitlisted", count: (c) => c.waitlisted, states: ["waitlisted"] },
  { label: "Rejected", noun: "rejected", count: (c) => c.rejected, states: ["rejected"] },
];

const COUNT_LINK =
  "rounded-sm tabular-nums text-primary underline-offset-4 hover:underline focus-visible:focus-ring";

function CountLink({ href, count, noun }: { href: string; count: number; noun: string }) {
  return (
    <Link
      href={href}
      // Starts with the number it shows: "3 waitlisted".
      aria-label={`${count} ${noun}`}
      className={COUNT_LINK}
    >
      {count}
    </Link>
  );
}

/**
 * The big count and what's left of it. Two narrow cards side by side put the
 * second under the first on both, so their bars and rows still line up.
 */
function Headline({ count, rest, paired }: { count: ReactNode; rest: ReactNode; paired: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1",
        paired && "@[30rem]:flex-col @[30rem]:items-start @3xl:flex-row @3xl:items-baseline"
      )}
    >
      <p className="text-h1 tabular-nums">{count}</p>
      <p className="text-small text-muted-foreground">{rest}</p>
    </div>
  );
}

/** One of the pair: a label, a headline, and rows that sit on the card's bottom edge. */
function NumbersCard({
  label,
  className,
  headline,
  children,
}: {
  label: string;
  className?: string;
  headline: ReactNode;
  /** The rows; left out when there is nothing to break down. */
  children?: ReactNode;
}) {
  const labelId = useId();
  return (
    <Card role="group" aria-labelledby={labelId} className={cn("gap-4", className)}>
      <CardHeader>
        {/* A label, as StatCard's: on Overview the list beside it is the Registrations heading. */}
        <p id={labelId} className="text-small font-medium text-muted-foreground">
          {label}
        </p>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {headline}
        {/* Side by side the cards are equally tall, so both lists' rows line up. */}
        {children ? <DetailList className="mt-auto">{children}</DetailList> : null}
      </CardContent>
    </Card>
  );
}

function ApplicationsCard({
  eventId,
  counts,
  className,
}: {
  eventId: string;
  counts: EventApplicationStatusCounts;
  className?: string;
}) {
  // The total is every submitted application, so this is what the rows add up to.
  const toReview = counts.submitted;
  const reviewed = counts.total - toReview;
  if (counts.total === 0) {
    return (
      <NumbersCard
        label="Applications"
        className={className}
        headline={<p className="text-muted-foreground">No applications yet</p>}
      />
    );
  }
  return (
    <NumbersCard
      label="Applications"
      className={className}
      headline={
        <>
          <Headline
            paired
            count={
              <>
                {reviewed}
                <span className="text-body-medium text-muted-foreground">
                  {" / "}
                  <CountLink
                    href={reviewListHref(eventId, [])}
                    count={counts.total}
                    noun={`${counts.total === 1 ? "application" : "applications"} in total`}
                  />
                  {" reviewed"}
                </span>
              </>
            }
            rest={
              toReview === 0 ? (
                "All reviewed"
              ) : (
                <Link href={reviewListHref(eventId, ["submitted"])} className={COUNT_LINK}>
                  {toReview} to review
                </Link>
              )
            }
          />
          <CountBar
            total={counts.total}
            solid={reviewed}
            label="Applications reviewed"
            valueText={`${reviewed} of ${counts.total} reviewed`}
          />
        </>
      }
    >
      {APPLICATION_ROWS.map((row, index) => (
        <DetailRow
          key={row.label}
          label={row.label}
          className={cn(ROW, index === APPLICATION_ROWS.length - 1 && "border-b-0 pb-0")}
        >
          <CountLink
            href={reviewListHref(eventId, row.states)}
            count={row.count(counts)}
            noun={row.noun}
          />
        </DetailRow>
      ))}
    </NumbersCard>
  );
}

/**
 * An event's numbers: a Registrations card (tickets and held offers against
 * capacity, who's going, holding an offer and checked in) and, for an event
 * that takes applications, an Applications card (how many are reviewed, and
 * the decisions). Side by
 * side where their container has room, stacked where it doesn't. The event
 * manager's Overview and the event drawer both show them.
 */
export function EventRegistrationsCard({
  eventId,
  capacity,
  tickets,
  heldOffers,
  release,
  seatsLeft,
  checkedIn,
  applications,
  className,
}: EventRegistrationsCardProps) {
  const capped = capacity != null;
  const left = capped ? Math.max(0, seatsLeft ?? capacity - tickets - heldOffers) : null;
  // Offers come from applications: the row shows on every event that takes
  // them (0 included), and on any other that still holds one.
  const showOffers = applications != null || heldOffers > 0;

  return (
    <div className="@container">
      <div className={cn("grid gap-4", applications && "@[30rem]:grid-cols-2")}>
        <NumbersCard
          label="Registrations"
          className={className}
          headline={
            <>
              <Headline
                paired={applications != null}
                count={
                  <>
                    {tickets}
                    {capped ? (
                      <span className="text-body-medium text-muted-foreground"> / {capacity}</span>
                    ) : null}
                  </>
                }
                rest={left === null ? "No capacity limit" : `${plural(left, "spot", "spots")} left`}
              />
              {capped ? <CountBar total={capacity} solid={tickets} held={heldOffers} /> : null}
            </>
          }
        >
          <DetailRow label="Going" className={ROW}>
            <span className="tabular-nums">{tickets}</span>
          </DetailRow>
          {showOffers ? (
            <DetailRow label={heldOffersLabel(release)} className={ROW}>
              <span className="tabular-nums">{heldOffers}</span>
            </DetailRow>
          ) : null}
          <DetailRow label="Checked in" className={cn(ROW, "border-b-0 pb-0")}>
            <span className="tabular-nums">{checkedIn}</span>
          </DetailRow>
        </NumbersCard>
        {applications ? (
          <ApplicationsCard eventId={eventId} counts={applications} className={className} />
        ) : null}
      </div>
    </div>
  );
}
