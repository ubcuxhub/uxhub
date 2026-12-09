/**
 * Tutorial filming stages. Stage N is the database just before video N is
 * filmed, and each stage holds everything the one before it does (a status
 * may move on: a submitted application is accepted by stage 6).
 *
 * The data builders in this folder read the stage; the shared reconcile code
 * never sees it. See docs/tutorial-filming.md for the videos.
 */

import type { TutorialStage } from "../../lib/targets.ts";
import {
  addDays,
  startOfUtcDay,
  vancouverWallClockMs,
} from "../../lib/relative-dates.ts";

/** What each stage sets up, for the run's notice and the docs. */
export const TUTORIAL_STAGE_STATES: Record<TutorialStage, string> = {
  1: "background data only, no tutorial event, no Jane Doe",
  2: "tutorial event published, no Jane Doe",
  3: "Jane Doe signed up and set up, no membership",
  4: "Jane has a membership, no application",
  5: "Jane's application submitted with eight others; John Doe accepted with a ticket",
  6: "Jane accepted with a ticket; no teams yet",
  7: "event day: Jane's team with John, other teams, check-in open",
  8: "same as stage 7",
  9: "same as stage 7",
};

/** The first stage at which each piece of the tutorial story exists. */
export const STAGE = {
  /** The tutorial event, as video 1 leaves it. */
  tutorialEvent: 2,
  /** Jane Doe, signed up and through member setup (video 2). */
  jane: 3,
  /** Jane's membership (video 3). */
  janeMember: 4,
  /** Jane's application and the rest of the review queue (video 4). */
  applications: 5,
  /** Jane accepted with a ticket (video 5). */
  janeAccepted: 6,
  /** Event day: teams formed (video 6), check-in open. */
  eventDay: 7,
} as const;

export function reached(stage: TutorialStage, from: number): boolean {
  return stage >= from;
}

/** The Vancouver calendar day of `now`, as a UTC midnight. */
export function pacificToday(now: Date): Date {
  return startOfUtcDay(new Date(vancouverWallClockMs(now.getTime())));
}

/** `HH:mm` for minutes after midnight. */
export function wallTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** How long the tutorial event runs, door check-in to the last item, in minutes. */
export const TUTORIAL_EVENT_MINUTES = 390;

/**
 * When the tutorial event happens. Before stage 7 it is two weeks after the
 * run, from 9:30, with applications open (they opened a week before the run).
 * From stage 7 it is happening on the run's day: it starts at the top of the
 * hour before the run, so check-in is open, and applications closed three
 * days before. A run after 23:00 Vancouver time starts it at 17:00, which has
 * ended by then; re-seed the next day.
 */
export function tutorialEventSchedule(now: Date, stage: TutorialStage) {
  const today = pacificToday(now);
  if (reached(stage, STAGE.eventDay)) {
    const hour = new Date(vancouverWallClockMs(now.getTime())).getUTCHours();
    return {
      day: today,
      startMinutes: Math.min(Math.max(hour - 1, 0), 17) * 60,
      opens: addDays(today, -21),
      closes: addDays(today, -3),
    };
  }
  const day = addDays(today, 14);
  return {
    day,
    startMinutes: 9 * 60 + 30,
    opens: addDays(today, -7),
    closes: addDays(day, -3),
  };
}
