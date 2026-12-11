/**
 * The data a seed run writes, as one value: the seam between the reconcile
 * code (`index.ts`, `lib/`) and the fixtures (`data/`).
 *
 * - `default` wraps the everyday development fixtures in `data/*.ts`.
 * - `tutorials` is the filming dataset in `data/tutorials/`, built for a
 *   stage: the state just before tutorial video N (`data/tutorials/stages.ts`).
 *
 * The two never share a database. The seed reconciles to one dataset and
 * prunes what it doesn't describe, so `assertDatasetMatchesDatabase` stops a
 * run that finds the other dataset's marker accounts; switch by resetting.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { buildSeedCrowd, CROWD_EMAIL_DOMAINS } from "./data/crowd.ts";
import { buildSeedWorkingDrafts, type SeedWorkingDraft } from "./data/drafts.ts";
import { buildSeedEvents, type SeedEvent } from "./data/events.ts";
import { membershipTypes } from "./data/membership-types.ts";
import { FORMER_REVIEWER, seedReviewNotes, type SeedReviewNote } from "./data/review-notes.ts";
import { seedTeams, type SeedTeam } from "./data/teams.ts";
import { buildSeedUsers, RETIRED_FIXTURE_EMAILS, type SeedUser } from "./data/users.ts";
import { TUTORIAL_CROWD_EMAILS } from "./data/tutorials/crowd.ts";
import { buildTutorialEvents } from "./data/tutorials/events.ts";
import { buildTutorialReviewNotes } from "./data/tutorials/review-notes.ts";
import { TUTORIAL_STAGE_STATES } from "./data/tutorials/stages.ts";
import { buildTutorialTeams } from "./data/tutorials/teams.ts";
import { buildTutorialUsers, TUTORIAL_MARKER_EMAILS } from "./data/tutorials/users.ts";
import type { CrowdRecognition } from "./lib/crowd-recognition.ts";
import type { FormerReviewer } from "./lib/review-notes.ts";
import type { SeedDatasetName, TutorialStage } from "./lib/targets.ts";
import type { TablesInsert } from "../../src/lib/supabase/database.types.ts";

export interface SeedDataset {
  name: SeedDatasetName;
  /** One line for the run's notices; null prints nothing (the default). */
  notice: string | null;
  membershipTypes: TablesInsert<"membership_types">[];
  buildEvents(now: Date): SeedEvent[];
  /** Login fixtures, then the crowd. */
  buildUsers(events: SeedEvent[], now: Date): SeedUser[];
  /** Unfinished builder drafts (local only, `TargetPolicy.workingDrafts`). */
  buildWorkingDrafts(now: Date): SeedWorkingDraft[];
  teams: readonly SeedTeam[];
  reviewNotes: readonly SeedReviewNote[];
  /** Addresses an earlier version of this dataset created; deleted first. */
  retiredFixtureEmails: readonly string[];
  /** How the prune recognises this dataset's crowd. */
  crowd: CrowdRecognition;
  /** The deleted account behind "Deleted user" notes, or null for none. */
  formerReviewer: FormerReviewer | null;
  /** Accounts that mark a database as holding this dataset. */
  markerEmails: readonly string[];
  /** The command that resets a local database for this dataset. */
  resetCommand: string;
}

/** Login fixtures always present in the default dataset, never in another. */
export const DEFAULT_MARKER_EMAILS: readonly string[] = [
  "admin-explorer@example.com",
  "manager-no-membership@example.com",
];

export const defaultDataset: SeedDataset = {
  name: "default",
  notice: null,
  membershipTypes,
  buildEvents: buildSeedEvents,
  buildUsers: (events, now) => [...buildSeedUsers(events, now), ...buildSeedCrowd(events, now)],
  buildWorkingDrafts: buildSeedWorkingDrafts,
  teams: seedTeams,
  reviewNotes: seedReviewNotes,
  retiredFixtureEmails: RETIRED_FIXTURE_EMAILS,
  crowd: { kind: "domains", domains: CROWD_EMAIL_DOMAINS },
  formerReviewer: FORMER_REVIEWER,
  markerEmails: DEFAULT_MARKER_EMAILS,
  resetCommand: "pnpm supabase:local",
};

export function tutorialDataset(stage: TutorialStage): SeedDataset {
  return {
    name: "tutorials",
    notice: `Dataset: tutorials, stage ${stage} (${TUTORIAL_STAGE_STATES[stage]}).`,
    // The default dataset's tiers, which mirror production's.
    membershipTypes,
    buildEvents: (now) => buildTutorialEvents(now, stage),
    buildUsers: (events, now) => buildTutorialUsers(events, now, stage),
    buildWorkingDrafts: () => [],
    teams: buildTutorialTeams(stage),
    reviewNotes: buildTutorialReviewNotes(stage),
    retiredFixtureEmails: [],
    crowd: { kind: "emails", emails: TUTORIAL_CROWD_EMAILS },
    formerReviewer: null,
    markerEmails: TUTORIAL_MARKER_EMAILS,
    resetCommand: `pnpm supabase:local --tutorials=${stage}`,
  };
}

export function loadDataset(name: SeedDatasetName, stage: TutorialStage | null): SeedDataset {
  return name === "tutorials" ? tutorialDataset(stage ?? 1) : defaultDataset;
}

/** Every dataset's markers, to find the ones a run must not write over. */
const MARKERS: Record<SeedDatasetName, readonly string[]> = {
  default: DEFAULT_MARKER_EMAILS,
  tutorials: TUTORIAL_MARKER_EMAILS,
};

/**
 * Stops the run, before anything is written, when the database holds another
 * dataset's marker accounts. Reconciling would prune that dataset's events
 * and crowd and leave its login accounts behind, a mix neither dataset
 * describes.
 */
export async function assertDatasetMatchesDatabase(
  supabase: SupabaseClient,
  dataset: SeedDataset
): Promise<void> {
  const foreign = Object.entries(MARKERS).filter(([name]) => name !== dataset.name);
  const emails = foreign.flatMap(([, markers]) => markers);
  const { data, error } = await supabase.from("user_info").select("email").in("email", emails);
  if (error) throw new Error(`Reading dataset marker accounts failed: ${error.message}`);
  const found = (data ?? []).map((row) => row.email as string);
  if (found.length === 0) return;

  const other = foreign.find(([, markers]) => markers.some((email) => found.includes(email)))![0];
  throw new Error(
    `This database holds the ${other} dataset (${found.join(", ")}), not the ${dataset.name} one.\n` +
      `  Nothing was written. Reset it for the ${dataset.name} dataset: ${dataset.resetCommand}`
  );
}
