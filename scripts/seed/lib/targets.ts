/**
 * Which database the seed writes to, and what it is allowed to do there.
 *
 * The target used to be implicit — whatever `NEXT_PUBLIC_SUPABASE_URL` happened
 * to hold — which made a stale `.env.local` the difference between seeding a
 * throwaway local database and rewriting the deployed one. It is now chosen
 * explicitly with `--target`, and each target validates that its URL actually
 * looks like the environment it claims to be, so a mispaste fails loudly
 * instead of silently hitting the wrong project.
 *
 * The two targets exist for different reasons and get different powers:
 *
 * - `local` is disposable, so the seed reconciles it fully — it deletes rows the
 *   seed data no longer describes.
 * - `prod` holds real data, so the seed never deletes, and it only updates an
 *   event it can tell it wrote and nobody has touched since (see
 *   `lib/event-ownership.ts`). It writes demo events for admins to work with
 *   while the student-facing events feature is unlaunched, and it never writes
 *   user fixtures or membership tiers.
 */

export type SeedTarget = "local" | "prod";

export const SEED_TARGETS: SeedTarget[] = ["local", "prod"];

export interface TargetPolicy {
  /** Delete seed-owned rows the data no longer describes. */
  prune: boolean;
  /** Write auth users, profiles, purchases, and registrations. */
  users: boolean;
  /**
   * Write membership tiers. Production's are live (students buy them) and
   * admins edit them in Club Settings, so a prod run would revert those edits.
   */
  memberships: boolean;
  /**
   * Force every seeded event to `draft`.
   *
   * The public RLS policy on `events` is `using (status = 'active')`, so an
   * active row stays readable through the anon API even while the
   * `studentEvents` flag hides every page that renders it. Draft rows are
   * invisible to that policy and fully visible to `admin_select_all_events`,
   * which is exactly the audience prod demo data is for.
   */
  forceDraft: boolean;
  /**
   * Write `data/drafts.ts`, the unfinished builder drafts, through the
   * builder's save RPC. Local only: prod's demo events are finished rows, and
   * the seed keeps out of the builder's document and mirror tables there.
   */
  workingDrafts: boolean;
  /**
   * Treat an existing row whose natural key matches the seed data as the
   * seed's, and overwrite it: an event by slug, a mentor by name, a sponsor by
   * logo. Local only. On prod a slug is not proof of ownership, so an event is
   * written only while it still looks as the seed left it
   * (`planProdEvents`), and a mentor or sponsor that already exists is linked
   * as it is, never rewritten.
   */
  claimsByKey: boolean;
}

export const TARGET_POLICIES: Record<SeedTarget, TargetPolicy> = {
  local: { prune: true, users: true, memberships: true, forceDraft: false, workingDrafts: true, claimsByKey: true },
  prod: { prune: false, users: false, memberships: false, forceDraft: true, workingDrafts: false, claimsByKey: false },
};

/** Env var names each target reads its connection from. */
export const TARGET_ENV_KEYS: Record<SeedTarget, { url: string; secretKey: string }> = {
  local: {
    url: "NEXT_PUBLIC_SUPABASE_URL",
    secretKey: "SUPABASE_SECRET_KEY",
  },
  // Deliberately not `NEXT_PUBLIC_*`: the dev server reads the same
  // `.env.local`, and anything with that prefix is inlined into the client
  // bundle. These are script-only.
  prod: {
    url: "SEED_PROD_SUPABASE_URL",
    secretKey: "SEED_PROD_SUPABASE_SECRET_KEY",
  },
};

export interface ResolvedTarget {
  target: SeedTarget;
  url: string;
  secretKey: string;
  policy: TargetPolicy;
}

export function isLocalHost(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function parseTarget(value: string): SeedTarget {
  if (value === "local" || value === "prod") return value;

  throw new Error(
    `Unknown --target "${value}". Supported: ${SEED_TARGETS.join(", ")}`
  );
}

function secretKeyRole(secretKey: string): string | null {
  if (secretKey.startsWith("sb_secret_")) return "service_role";
  if (secretKey.split(".").length !== 3) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(secretKey.split(".")[1], "base64url").toString("utf8")
    ) as { role?: unknown };
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/**
 * Reads the target's credentials and checks the URL matches the target's shape.
 *
 * Kept free of I/O so the rules can be tested directly: `env` is passed in
 * rather than read from `process.env`.
 */
export function resolveTarget(
  target: SeedTarget,
  env: Record<string, string | undefined>
): ResolvedTarget {
  const keys = TARGET_ENV_KEYS[target];
  const url = env[keys.url]?.trim();
  const secretKey = env[keys.secretKey]?.trim();

  if (!url || !secretKey) {
    throw new Error(
      `Missing ${keys.url} or ${keys.secretKey} for --target=${target}.\n` +
        `  Add both to .env.local. Run via \`pnpm seed\`, which loads it with --env-file.`
    );
  }

  const keyRole = secretKeyRole(secretKey);
  if (keyRole !== "service_role") {
    const detail = keyRole ? ` (configured role: ${keyRole})` : "";
    throw new Error(
      `${keys.secretKey} must be a Supabase secret/service-role key${detail}.\n` +
        "  An anon or publishable key can read public rows but cannot run the seed."
    );
  }

  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`${keys.url} is not a valid URL: "${url}"`);
  }

  const local = isLocalHost(url);

  if (target === "local" && !local) {
    throw new Error(
      `--target=local expects a local Supabase, but ${keys.url} points at ${host}.\n` +
        `  This script uses the service-role key and bypasses RLS. Check .env.local,\n` +
        `  or use --target=prod if you meant the deployed project.`
    );
  }

  if (target === "prod" && local) {
    throw new Error(
      `--target=prod expects the deployed Supabase, but ${keys.url} points at ${host}.\n` +
        `  Check ${keys.url} in .env.local.`
    );
  }

  return { target, url, secretKey, policy: TARGET_POLICIES[target] };
}

/**
 * Which data the seed writes. `default` is the everyday development dataset
 * (`data/*.ts`); `tutorials` is the filming dataset (`data/tutorials/`), at a
 * stage: the state just before tutorial video N. The two never share a
 * database: switch by resetting (`pnpm supabase:local [--tutorials[=N]]`).
 */
export type SeedDatasetName = "default" | "tutorials";

export const SEED_DATASETS: SeedDatasetName[] = ["default", "tutorials"];

/** Tutorial stages, one per video: stage N is the state just before video N. */
export const TUTORIAL_STAGES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type TutorialStage = (typeof TUTORIAL_STAGES)[number];

export function parseDataset(value: string): SeedDatasetName {
  if (value === "default" || value === "tutorials") return value;

  throw new Error(
    `Unknown --dataset "${value}". Supported: ${SEED_DATASETS.join(", ")}`
  );
}

export function parseStage(value: string): TutorialStage {
  const stage = TUTORIAL_STAGES.find((candidate) => String(candidate) === value);
  if (stage !== undefined) return stage;

  throw new Error(
    `Unknown --stage "${value}". Supported: ${TUTORIAL_STAGES.join(", ")}`
  );
}

/**
 * Checks the dataset flags against each other and the target, and fills in
 * the stage. `--stage` belongs to the tutorial dataset only, and the tutorial
 * dataset is local only: its accounts share a known password and its events
 * are filming props, so `--target=prod` is refused outright.
 */
export function resolveDatasetSelection(
  dataset: SeedDatasetName,
  stage: TutorialStage | null,
  target: SeedTarget
): { dataset: SeedDatasetName; stage: TutorialStage | null } {
  if (dataset !== "tutorials" && stage !== null) {
    throw new Error("--stage is only available with --dataset=tutorials.");
  }
  if (dataset === "tutorials" && target !== "local") {
    throw new Error(
      `--dataset=tutorials is not available with --target=${target}.\n` +
        "  The tutorial dataset is for filming against a local Supabase only."
    );
  }
  return { dataset, stage: dataset === "tutorials" ? (stage ?? 1) : null };
}
