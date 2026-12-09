/**
 * Reviewer notes on the tutorial event's queue, from stage 5, so video 5
 * opens on a queue other reviewers have started. The presenter adds Jane's
 * notes on camera. No former reviewer: the tutorial dataset has no deleted
 * accounts.
 */

import type { TutorialStage } from "../../lib/targets.ts";
import type { SeedReviewNote } from "../review-notes.ts";
import { crowdEmail, PEOPLE } from "./crowd.ts";
import { TUTORIAL_EVENT_SLUG } from "./events.ts";
import { reached, STAGE } from "./stages.ts";
import { TUTORIAL_ACCOUNTS } from "./users.ts";

export function buildTutorialReviewNotes(stage: TutorialStage): SeedReviewNote[] {
  if (!reached(stage, STAGE.applications)) return [];
  return [
    {
      applicantEmail: crowdEmail(PEOPLE[0]),
      eventSlug: TUTORIAL_EVENT_SLUG,
      authorEmail: TUTORIAL_ACCOUNTS.admin2,
      minutesAfterSubmission: 6 * 60,
      body: "Clear motivation and research experience from class. Strong yes from me.",
    },
    {
      applicantEmail: crowdEmail(PEOPLE[0]),
      eventSlug: TUTORIAL_EVENT_SLUG,
      authorEmail: TUTORIAL_ACCOUNTS.manager1,
      minutesAfterSubmission: 9 * 60,
      body: "Agreed. She came to the Welcome Back Social too.",
    },
    {
      applicantEmail: crowdEmail(PEOPLE[2]),
      eventSlug: TUTORIAL_EVENT_SLUG,
      authorEmail: TUTORIAL_ACCOUNTS.admin2,
      minutesAfterSubmission: 8 * 60,
      body: "First year applying. Would pair well with a more experienced team.",
    },
  ];
}
