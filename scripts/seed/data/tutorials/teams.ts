/**
 * Tutorial event teams, from stage 7 (event day): Jane's team, which John
 * joined through her invite link in video 6, two crowd teams, and two
 * accepted attendees with no team, for staff to place (TUT-002). Made through
 * create_team and join_team like the default dataset's (see data/teams.ts).
 */

import type { TutorialStage } from "../../lib/targets.ts";
import type { SeedTeam } from "../teams.ts";
import { crowdEmail, PEOPLE } from "./crowd.ts";
import { TUTORIAL_EVENT_SLUG } from "./events.ts";
import { reached, STAGE } from "./stages.ts";
import { JANE_TEAM_NAME, TUTORIAL_ACCOUNTS } from "./users.ts";

const crowd = (index: number) => crowdEmail(PEOPLE[index]);

export function buildTutorialTeams(stage: TutorialStage): SeedTeam[] {
  if (!reached(stage, STAGE.eventDay)) return [];
  return [
    {
      eventSlug: TUTORIAL_EVENT_SLUG,
      name: JANE_TEAM_NAME,
      ownerEmail: TUTORIAL_ACCOUNTS.jane,
      memberEmails: [TUTORIAL_ACCOUNTS.john],
    },
    {
      eventSlug: TUTORIAL_EVENT_SLUG,
      name: "Night Owls",
      ownerEmail: crowd(0),
      memberEmails: [crowd(2), crowd(5)],
    },
    {
      eventSlug: TUTORIAL_EVENT_SLUG,
      name: "Wireframe Wizards",
      ownerEmail: crowd(8),
      memberEmails: [crowd(11)],
    },
    // Accepted with tickets and no team: crowd 14 and 17.
  ];
}
