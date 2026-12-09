# Seed

Reconciles a Supabase database to the fixtures in `data/`. Idempotent — run it
as often as you like.

```bash
pnpm seed                  # local: make the database match the seed data
pnpm seed --target=prod    # prod: add and refresh demo events, never delete
pnpm seed --dry-run        # print the plan, write nothing
pnpm seed --no-prune       # local: sync without deleting
pnpm seed --only=events    # storage | memberships | events | users
pnpm seed --dataset=tutorials --stage=5   # the tutorial filming dataset
```

Everything below describes the `default` dataset unless it says otherwise;
the [tutorial dataset](#tutorial-dataset) has its own section.

## Targets

The target defaults to `local`; `prod` has to be asked for with `--target=prod`.
Each target checks that its URL really is the environment it claims to be — a
mispaste fails instead of hitting the wrong project.

|                        | `local` (default)             | `prod`                          |
| ---------------------- | ----------------------------- | ------------------------------- |
| URL                    | `NEXT_PUBLIC_SUPABASE_URL`    | `SEED_PROD_SUPABASE_URL`        |
| Key                    | `SUPABASE_SECRET_KEY`         | `SEED_PROD_SUPABASE_SECRET_KEY` |
| Deletes stale rows     | yes, unless `--no-prune`      | **never**                       |
| Existing event with a seed slug | overwritten           | only if untouched (below), else skipped whole |
| Existing mentor or sponsor (same name or logo) | overwritten | linked as is, never rewritten |
| People and sponsor links | rewritten whole (added only with `--no-prune`) | added, never removed |
| Login fixtures         | yes                           | **never**                       |
| Crowd accounts         | yes                           | **never**                       |
| Membership tiers       | yes                           | **never** (edited in Club Settings) |
| Event status           | as written in `data/events.ts`| forced to `draft`               |
| `first_published_at`   | as written (one fixture)      | never written                   |
| Working drafts (`data/drafts.ts`) | yes                | **never**                       |
| Builder documents on seeded events | discarded         | the event is skipped (an admin's unsaved work) |
| `event-images` bucket  | created if missing            | must already exist              |

Both live in `.env.local`. The prod keys are deliberately not `NEXT_PUBLIC_*`:
the dev server reads the same file, and that prefix would inline a service-role
key into the client bundle.

### Which events prod writes

A slug is not proof the seed owns a row: seed slugs are ordinary event names,
and an admin can turn a seeded demo event into the real one. So prod writes an
event only when it creates it, or when the existing row still looks exactly as
an earlier prod run left it (`planProdEvents` in `lib/event-ownership.ts`):

- a draft, never published (`first_published_at`), not scheduled
  (`publish_at`) and not canceled
- no builder document (`working_document`)
- name, short overview and long overview equal to the seed data's
- no purchase, ticket, application, team membership or reviewer note

Anything else is skipped whole, the event row and everything hanging off it
(check-in sessions, questions, agenda, people, sponsors, links, builder
settings), and the run lists each skipped slug with the reason. That includes a
demo event whose name or overview the seed data has since changed (a name with
a year in it changes at the turn of the year): delete it in the admin UI and the
next run recreates it.

Mentors and sponsors are shared directories, so prod links an existing one with
the same name (or logo) as it is and never rewrites it, and it only ever adds
people and sponsor links. A builder's event-owned copy (`owner_event_id`) is
never matched, on either target.

### Why prod forces drafts

The public RLS policy on `events` is `using (status = 'active')`, so an active
row stays readable through the anon API even though the `studentEvents` flag
hides every page that renders it. Drafts are invisible to that policy and fully
visible to admins, which is who the prod demo data is for. Flip one to active by
hand when you want to check the public view.

Prod also expects its migrations to be applied already (`pnpm exec supabase db push`)
— the run fails with that instruction if the storage bucket is missing.

## What gets deleted (local only)

`pnpm seed` reconciles *to* its data, so it removes seed-owned rows the data no
longer describes. That is what makes event checkout re-testable: buy a ticket as
a fixture account, re-run the seed, and the purchase is gone.

Deletion is scoped by ownership, not by table:

| Prunable                                                  | Never touched                                       |
| --------------------------------------------------------- | --------------------------------------------------- |
| Events and membership tiers matched by slug                | Auth users and profiles created by hand              |
| Mentors, sponsors, check-in sessions, application questions| Purchases, tickets and applications owned by any other account |
| People sections, links, meeting details and agenda days of seed events | Teams owned by any other account                   |
| Purchases, tickets and applications owned by the fixture accounts, crowd included | Covers uploaded through the admin UI (`covers/`)     |
| Application files under a fixture account's folder that no kept answer names | Crowd-domain profiles somebody signed up with (they have an Auth user) |
| Crowd accounts `data/crowd.ts` no longer lists, with their tickets and applications |                                    |
| Teams the fixture accounts own or joined, other than `data/teams.ts`'s |                                               |
| Reviewer notes the fixture accounts wrote, other than `data/review-notes.ts`'s | Reviewer notes by any other account   |
| Cover images under the `seed/covers/` storage prefix       |                                                      |

An extra event survives if an account created by hand holds anything on it: a
purchase, ticket, application, team membership or reviewer note. Only purchases
are `on delete restrict`; the rest cascade off `events`, so the prune checks for
all of them before it deletes (`findEventHolders` in `lib/event-ownership.ts`)
and the run, dry or real, names the event and what kept it. The seed's own
accounts (login fixtures, retired fixtures, the former reviewer and Auth-less
crowd profiles) never keep an event. Mentors, sponsors, and tiers survive the
same way through their `restrict` link tables.

## Fixtures

`data/events.ts` — 19 events. `EVENT_PHASES` at the top is the index of what
each one is for. The biggest group is **purchasable**: upcoming, active,
registration open, and left unbought by every login fixture so event checkout
can be run repeatedly. A test fails if a login fixture's purchase ever lands on
one. The crowd may hold seats there (nobody signs in as it), but each
purchasable event keeps at least `PURCHASABLE_MIN_SEATS_LEFT` (3) seats free
after its tickets and open offers; `thinkbox-office-tour` sits at exactly that,
the nearly-full state. The rest cover past events, still active so members keep
their history, a closed registration window, a not-yet-open one, and:

| Phase | Event | State |
| --- | --- | --- |
| `happeningToday` | `design-jam-today` | Free, one day, started an hour before the run and lasting six hours, with door check-in open throughout. For "happening now" highlighting and check-in rehearsal: `student-innovator@example.com` holds an unscanned ticket, nine crowd tickets are already checked in. Times move with the run, so re-seed to bring it back |
| `soldOut` | `figma-basics-workshop` | Registration open, all 20 seats held by the crowd, so the badge reads "Full". One crowd purchase was canceled as sold out |
| `draft` | `ux-research-workshop` | Draft, no schedule |
| `scheduled` | `accessibility-audit-clinic` | Draft with `publish_at` three days out (17:00 UTC), the admin "Scheduled" state. The database's own publication job (20261027230347) is armed by the write and *will* publish it if the local database is still up then; the next run puts it back. `--target=prod` writes no `publish_at`, since that would undo the forced draft |
| `draftWithRegistrations` | `content-design-workshop` | Published a month ago (`first_published_at`), sold six tickets to the crowd, then taken back to draft: the one way a draft holds registrations now that drafts can't be registered for. The builder shows pricing, registration mode and the capacity floor as locked, and the URL as locked after publication. No login fixture holds a ticket. `first_published_at` only takes on a fresh row (the guard pins it on update) and prod never writes it |

A local run writes `working_document: null` on these rows. They are finished
events; a document left by an older builder Save draft would otherwise survive the run
and win over the seeded columns wherever a draft is presented, and on the
scheduled fixture it made the run fail (only an unscheduled draft may hold one).
Prod leaves an event holding a document alone altogether, since it may be an
admin's unsaved work.

### Banners

The page header banner is `header_image_url` or `header_colour`, never both
(`events_header_image_or_colour`); with neither, the member page shows the muted
fallback and the marketing page shows no banner. The fixtures cover all three:

| Banner | Events |
| --- | --- |
| Uploaded image (`bannerKey`) | `design-sprint-upcoming`, `uxathon-upcoming` (the featured card), `thinkbox-office-tour`, `spring-showcase`, `accessibility-audit-clinic` (scheduled draft), and the `alumni-mixer` working draft |
| Colour (`header_colour`) | `design-sprint-past`, `uxathon-past`, `figma-basics-workshop`, `portfolio-review-night` (the builder's presets), `design-jam-today` (`#2F7D6D`, not a preset, so it shows as a custom swatch), and `design-ethics-roundtable`'s builder default |
| Neither | the other nine |

Banner images are `data/images/banner-*.png`, 1600x400 (the builder's minimum
for a header), uploaded with the covers under `seed/covers/`. They are
generated gradients with no third-party content. `bannerKey` replaced a
hotlinked 800px Unsplash URL that `design-sprint-upcoming` used to carry.

### Working drafts

`data/drafts.ts` — two drafts saved through the event builder and never
finished, the unified lifecycle's `working_document` state. They are written
through `save_event_working_document`, the RPC the builder's Save draft called
before it applied edits, so each row is what such a save made: the document, its representable fields
projected into the columns, and the legacy `admin_event_drafts` mirror.

| Draft | State |
| --- | --- |
| `design-ethics-roundtable` | Barely started: name and short overview only. Undated, so `/portal/events` leaves it out; no cover; paid with no amount, so `regular_price` is null |
| `alumni-mixer` | Nearly finished: dated, free, capacity, cover and banner, but no long overview, so publishing is refused. Staff see it on `/portal/events`, presented from the document |

A repeat run sends the same document, which the RPC treats as a no-op (no new
revision). A draft edited in the builder is overwritten from its current
revision, and one finished and published through the app is put back to draft
first. Local only (`TargetPolicy.workingDrafts`). The slugs are pruned with the
events, and `lib/working-drafts.test.ts` holds the documents to the builder's
own defaults and parser.

Every event uses operational Free/Paid settings (`pricing_policy = figma`):
active members are free; non-members and lapsed members pay the configured CAD
price. Free purchases have no Square payment/customer ID. Short overviews are
at most 50 characters, with the full prose retained as the long overview.
Hosted/external/disabled marketing settings are saved fixtures; destination/Home
activation remains deferred (AEB-041), as do application release/confirmation
and attendee/staff team workflows (AEB-043/044). Existing foundations remain.

On a full local seed with pruning, conversion from legacy fixture pricing first
checks every affected event for non-fixture purchases, tickets or applications.
If any exist, conversion refuses before deleting records; use a separate fresh
local database. Otherwise it removes only fixture tickets/purchases (check-ins
cascade), temporarily expires fixture offers, and restores them through the user pass.
Event/application/question/team identities and durable question locks survive;
no trigger is disabled. A partial local failure can be retried. Locked legacy
conversion refuses `--no-prune`, `--only=events` and prod; normal repeated runs
with matching pricing support these modes. Prod still forces draft/no schedule,
never prunes and never writes fixture accounts. No production run is needed.

Beyond dates and prices, the fixtures fill in the event page:

| Event | Dates | Also seeds |
| --- | --- | --- |
| `design-sprint-past`, `design-sprint-upcoming` | Monday to the next week's Friday | 6-day agenda over two weeks (week tabs), Mentors, teams of 3–4, Slack and participant package links. Two agenda item links: Final presentations → slides template (everyone), Crazy eights and storyboards → storyboard template (going only) |
| `uxathon-past`, `uxathon-upcoming` | Saturday to Sunday | 2-day agenda, Speakers, Judges, Panelists, Mentors and a custom Organizers section, teams of 2–4, links (the past one has a recap). The upcoming one is featured |
| `thinkbox-office-tour`, `portfolio-review-night`, `student-panel` | One day | A one-day agenda |
| `mentorship-program` | Ongoing | Teams open for two weeks, with going-only links. Three agenda sessions months apart (kickoff, mid-point critique, showcase), so the agenda shows a tab per day |
| `industry-talk-ai-and-ux`, `student-panel` | — | Online, with meeting details |
| `industry-talk-design-systems` | — | Hybrid, with meeting details the three deep fixtures can see |

People sections use the builder's ordered groups (Judges, Mentors, Speakers,
Panelists, or a custom title), and the portal event page shows each as its own
card. The uxathons have one of every kind, and `design-sprint-upcoming` has
one person in two sections. Full sponsor details and the remaining resource
placements are still deferred to AEB-042; saved settings do not imply those
flows are delivered.

Agendas live in `event_agenda_days` and `event_agenda_items`, not the legacy
`events.agenda` column, which the fixtures still fill for the public page.

`data/teams.ts` — teams, made through `create_team` and `join_team` after the
accounts' tickets exist, so they follow the app's rules. The purchasable events
can't hold fixture tickets, so the one team lives on `mentorship-program`:
`admin-explorer@example.com` owns Pixel Pushers with `no-membership@example.com`,
and `student-innovator@example.com` holds a ticket with no team. A run keeps the
team's invite code and undoes team changes made through the app. Local only:
`--target=prod` writes no accounts, so no teams.

`data/review-notes.ts` — reviewer notes, the thread admins keep on an
application under review, on the crowd's `uxathon-upcoming` applications and
written by the admin login fixtures, so any admin you sign in as sees other
reviewers' notes. They cover a thread of three (Noah Fischer's), an edited note,
a long one cut at six lines (Isabel Costa's), notes on waitlisted, rejected and
accepted applications, and plenty of applications with none. One author is a
deleted account: a profile at `deleted+seed-former-reviewer@deleted.uxhub.invalid`
shaped the way `delete_account` leaves one, so its notes show as "Deleted user".
Times follow each application's `submitted_at`, fixed for the run's day. A run
matches notes on application, author and time, replaces one the data describes
differently, and deletes any other note a fixture wrote, such as one posted
through the review page. Local only: `--target=prod` writes no accounts, so no
notes.

`data/users.ts` — twelve local login accounts. **Password is `123456` for all of them.**
Ten cover every membership state crossed with the basic and admin roles:

| Membership | Non-admin                       | Admin                             |
| ---------- | ------------------------------- | --------------------------------- |
| Explorer   | `student-explorer@example.com`  | `admin-explorer@example.com`      |
| Innovator  | `student-innovator@example.com` | `admin-innovator@example.com`     |
| Faculty    | `faculty-member@ubc.ca`         | `admin-faculty@ubc.ca`            |
| Non-UBC    | `non-ubc@example.com`           | `admin-non-ubc@example.com`       |
| None       | `no-membership@example.com`     | `admin-no-membership@example.com` |

Every fixture but `admin-no-membership@example.com` and
`new-member@example.com` has a birthday and interest tags for the admin user
directory; the first is left empty so the dialog's empty state is visible. `student-explorer@example.com` is a verified student, verified
by `manager-no-membership@example.com`; everyone else is unverified. Each run
resets verification and profile photos to that, undoing changes made through
the admin dialog.

Interests are stored the way the app stores them: a label from the member
taxonomy (`INTEREST_OPTIONS`) becomes its id (`"UX research"` →
`ux-research`), which Settings → Profile shows as a chosen chip, and anything
else stays as written, the shape of a manager's free tag (visible only in the
admin directory). Most fixtures hold both; `non-ubc@example.com` holds only
free tags. Avatars cover the three Settings → Profile states:
`student-innovator@example.com` has an uploaded photo,
`student-explorer@example.com` and `admin-innovator@example.com` a preset
shape, and everyone else initials. Each run puts these back too.

`manager-no-membership@example.com` is the dedicated manager fixture. It can
edit users and roles and is the only fixture that can access Club Settings.

`new-member@example.com` (basic, no membership) is the one account that has not
done member setup, so signing in lands on `/portal/setup` instead of the portal
home. Every other fixture has `setup_step = 'done'`, like the existing members
the setup migration backfilled. Each run puts it back at step 1 ("What best
describes you?", unanswered: `user_type_confirmed_at` null) with no
dietary needs, photo or interests, undoing setup done through the UI. Every
other fixture has answered (a fixed `user_type_confirmed_at`), so membership
join skips the question for them and goes straight to their details. Dietary
needs are structured (`diets`, `allergies`, `other_allergies`): two fixtures
and six crowd accounts have one.

The tier decides `user_type` — `isEligibleForMembership` checks
`eligible_user_types.includes(user_type)` — so the faculty accounts are
`faculty` and need a `ubc.ca` address matching their own `faculty_email`, and
the non-UBC ones are `nonUbc`. Each type owns a mutually exclusive field set,
mirroring `completeMembershipProfile`; the validator rejects a fixture that
mixes them.

Three of the twelve are **deep** fixtures (`fullEventHistory: true`) carrying
purchased tickets across every phase, applications, and check-ins:
`admin-explorer@example.com`, `no-membership@example.com`, and
`student-innovator@example.com`. The other nine hold a membership purchase at
most — giving each of them a full timeline would be a lot of fixture data to
keep correct for very little.

`data/crowd.ts` — the **crowd**: 42 profile-only accounts (no Auth user, so
nobody can sign in as one), the shape of a member imported before they ever
signed in. They exist for volume: the admin users table, the review list,
attendee lists and CSV export. Everything is written out or derived from a list
index, so every run builds the same people. Addresses are on
`crowd.uxhub.test`, or `crowd.ubc.ca` for faculty (whose `faculty_email` must be
a ubc.ca address matching their own); those domains are how the prune
recognises the crowd, so never sign up with one. They cover:

- Someone with one name: `kai@crowd.uxhub.test` has an empty last name, as
  sign-up allows.
- Every user type, every tier, and no membership; two lapsed members
  (`membership_expires_at` in the past, for the renewal flow), one of them with
  a renewal pending (`membership_pre_ordered_type_id` and a `pending` purchase,
  "Pending — payment processing"); a `canceled` and a `failed` membership
  purchase; five students verified by the manager.
- Applications in every state admins see. `uxathon-upcoming`: 8 submitted, 4
  waitlisted, 3 accepted with a live offer (holding seats), 2 offer expired,
  4 registered, 3 rejected, plus `student-innovator`'s draft, which admins never
  see. Seven carry a portfolio PDF, uploaded to `application-files` at the path
  the app uses (`<user>/<application>/<question>/<file>`).
  `design-sprint-upcoming` has a smaller queue; `uxathon-past` has attendees
  with check-ins and rejections. Every application past draft has a fixed
  `submitted_at`, so the review list's order doesn't change between runs.
- Tickets, with completed purchases for paid ones: 22 on `thinkbox-office-tour`,
  20 on `figma-basics-workshop`, 16 on `design-jam-today`, 6 on the
  `content-design-workshop` draft, 20 on last year's
  `get-to-know-ux-hub` with door check-ins.

All of it goes through the same batched upserts as the login fixtures, so a run
takes a few seconds. `validateUserFixtures` also holds every event to its
capacity (tickets plus open offers, as `event_seat_counts_unfiltered` counts
them), since nothing in the database checks it on a direct insert.

Renaming a fixture leaves its old account behind, holding the idempotency keys
the new one needs. `RETIRED_FIXTURE_EMAILS` lists those addresses and the seed
deletes them before writing. Only ever put an address there that an earlier
version of the seed created.

`data/images/` — square cover PNGs and 1600x400 `banner-*.png` header banners,
uploaded to `event-images` under `seed/covers/`. Fixtures reference them by file
name through `imageKey` and `bannerKey`; `image_url` and `header_image_url` are
filled in at run time from the target's own host.

`data/profile-photos/` — the one uploaded profile photo (generated), written to
`profile-photos` at `profiles/<profile id>/<hex>.png`, the path the app's upload
uses and `user_info_profile_photo_path_owned` requires. The name is derived from
the profile, so a re-run overwrites the same object.

`data/membership-types.ts` — the four tiers. Names and descriptions mirror
production. Local only: production's tiers are live and admins edit them in
Club Settings, so `--target=prod` skips them rather than revert those edits.
Copy a production edit here by hand to keep local in step.

## Layout

| File                     | Role                                                        |
| ------------------------ | ----------------------------------------------------------- |
| `index.ts`               | CLI, orchestration, and the prune pass                       |
| `datasets.ts`            | the `SeedDataset` seam: the default and tutorial datasets, and the guard against mixing them |
| `lib/targets.ts`         | local vs prod resolution, per-target policy, and the dataset and stage flags |
| `lib/crowd-recognition.ts` | how the prune tells a dataset's crowd from other profiles  |
| `lib/reconcile.ts`       | upsert-by-slug and child reconciliation primitives           |
| `lib/reconcile-users.ts` | accounts, crowd, purchases, tickets, applications, files, and their prune |
| `lib/working-drafts.ts`  | unfinished builder drafts, through the builder's save RPC     |
| `lib/review-notes.ts`    | reviewer notes and their former-reviewer author: checks, reconcile, prune |
| `lib/pdf.ts`             | the one-page PDF behind seeded file answers                   |
| `lib/prune.ts`           | pure delete planning — the ownership rules live here         |
| `lib/event-ownership.ts` | which existing events prod may write, and who holds records on an event the local prune would delete |
| `lib/images.ts`          | cover upload, URL building, and stale-image cleanup          |
| `lib/user-fixtures.ts`   | fixture validation, run before anything is written           |
| `lib/relative-dates.ts`  | date helpers that keep the timeline relative to the run      |

Deletions are planned in `lib/prune.ts` before they happen, so `--dry-run` and a
real run cannot disagree about what would go.

## Adding a fixture

1. Edit the file in `data/`.
2. Add the slug to `EVENT_PHASES` if it is an event, and give it an `imageKey`
   (and a `bannerKey` or `header_colour`, or neither, for its banner).
3. `pnpm test scripts/seed` — the fixtures are validated and the timeline is
   held to its intended shape.
4. `pnpm seed --dry-run`, then `pnpm seed`.

Changing a slug is safe locally: prune removes the row under the old slug. On
prod it leaves the old row behind, to be deleted by hand. Changing an event's
name or overview makes prod skip the existing demo row (see "Which events prod
writes") until it is deleted by hand.

## Tutorial dataset

A second dataset for filming the tutorial videos against local Supabase
(`docs/tutorial-filming.md` has the videos, accounts and the event's field
values). It lives in `data/tutorials/` and is chosen with a flag:

```bash
pnpm supabase:local --tutorials            # reset, then stage 1
pnpm supabase:local --tutorials=5          # reset, then the state before video 5
pnpm seed --dataset=tutorials --stage=5    # re-seed without a reset
```

`reset-local.sh` turns `--tutorials[=N]` into `--dataset=tutorials --stage=N`.
`--dataset` takes `default` (the default) or `tutorials`; `--stage` takes 1–9,
only with tutorials, and defaults to 1. Unknown values fail with the
supported list. `--target=prod` refuses the tutorial dataset.

**The datasets never share a database.** The seed reconciles to one dataset and
prunes what it doesn't describe, so a run that finds the other dataset's
marker accounts (`DEFAULT_MARKER_EMAILS` in `datasets.ts`,
`TUTORIAL_MARKER_EMAILS` in `data/tutorials/users.ts`) stops before writing
and names the reset command to use. Switch datasets with `pnpm supabase:local`
or `pnpm supabase:local --tutorials[=N]`. Moving between stages works without
a reset (`pnpm seed --dataset=tutorials --stage=N`), since each stage is a
reconcile like any other, but a reset is the reliable way to retake a video.

`datasets.ts` is the seam: a `SeedDataset` holds the events, users and crowd,
working drafts, teams, reviewer notes, membership tiers, retired fixture
emails, crowd recognition and former reviewer a run writes. `index.ts` and
`lib/` take it as a value and never import `data/` themselves. The default
dataset wraps the files above unchanged. Stages are filtered in the tutorial
builders (`data/tutorials/`), so the reconcile code is stage-unaware.

| Stage | State (just before video N) |
| --- | --- |
| 1 | Background data only. No tutorial event, no Jane Doe |
| 2 | Tutorial event (`design-challenge`) published, with agenda, applications and teams as video 1 sets them up. No Jane Doe: she signs up on camera |
| 3 | Jane Doe signed up, setup done, no membership |
| 4 | Jane has an Explorer membership, no application |
| 5 | Jane's application submitted, with nine crowd applications; John Doe accepted with a ticket; three reviewer notes |
| 6 | Jane accepted with a ticket. No teams |
| 7 | The event is happening on the run day, check-in open. Jane owns Sticky Notes, which John joined; two crowd teams; two ticket holders without a team (for TUT-002's staff placement) |
| 8–9 | Same as 7 |

Each stage holds everything the stage before does; only statuses move on (the
queue's applications are decided at stage 7). Before stage 7 the event is two
weeks after the run with applications open; from stage 7 it starts at the top
of the hour before the run (17:00 at the latest) and runs six and a half hours.
Decision release is off (`SeedEvent.decisionRelease`), so an applicant sees a
decision at once. Dates stay relative to the run.

Accounts (password `123456`): `tutorial-admin1@example.com` and
`tutorial-admin2@example.com` (admin, "Admin 1" and "Admin 2"),
`tutorial-manager1@example.com` and `tutorial-manager2@example.com` (manager,
Club Settings), `jane.doe@example.com` (from stage 3), `john.doe@example.com`
and `bob.smith@example.com`. The crowd is 25 profile-only members with
ordinary names on `@example.com`. Because it shares the domain with the login
accounts, the prune recognises it by its listed addresses
(`TUTORIAL_CROWD_EMAILS`), not by domain: an account created on camera, such
as Jane at stages 1–2, is never pruned. Background data: four past events with
attendees and check-ins, two upcoming published events and one draft.
Membership tiers are `data/membership-types.ts`. No working drafts, no retired
fixtures, no former reviewer.

`lib/tutorial-dataset.test.ts` holds every stage to the validators, each stage
to containing the one before, stage 7's event to happening on the run day, and
the data to the spec's accounts with no test-looking names or domains.

## Production payment smoke test

The payment smoke-test tier is intentionally separate from the normal seed. It
creates one public `Payment Smoke Test` membership for `$1.23 CAD` and never
creates users or fabricated purchases. Apply all migrations before using it so
the `membership_types.active` column exists.

Use a dedicated basic-role account created through the normal production sign-up
flow. The account must have a complete membership profile and no active or
pending membership.

```bash
pnpm payment-smoke seed --target=prod --dry-run
pnpm payment-smoke seed --target=prod

# Complete the real checkout in production, then inspect application state.
pnpm payment-smoke status --target=prod

pnpm payment-smoke unseed --target=prod --dry-run
pnpm payment-smoke unseed --target=prod
```

Every command requires an explicit target and uses the same target-specific
environment variables and URL checks as `pnpm seed`. `seed` is idempotent and
refuses to overwrite a membership whose fixed name or slug belongs to another
row.

`status` reports purchase, fulfillment, webhook, and confirmation-email state.
It cannot confirm settlement; verify the payment's gross amount, fee, net amount,
and transfer in Square Dashboard, then confirm the transfer in the linked bank
account.

`unseed` first makes the tier inactive so it cannot be offered, assigned, or
purchased. It deletes an unreferenced tier. After a real purchase, it retains the
inactive tier because purchases and membership profiles deliberately keep their
financial references. It never removes purchases, webhook events, users, or
membership assignments.

Saved builder examples: `design-sprint-upcoming` includes Judges and a custom
Workshop hosts group alongside Mentors; selected upcoming/draft events include
single/multiple-date documents, online/public/Going locations and a per-date
room override. Design Sprint uses one check-in window per agenda day; the selected
single-day fixtures use their event window (split for the two-stop tour).
Repeated seeds retain session identities by name. Content documents reference reconciled people, sponsor and
resource identities, and only advance revision when content changes. Application
timing settings are saved without resetting the durable submitted-question lock;
release/expiry enforcement remains deferred. The seed does not expose protected
location or meeting data through the public event row.

### Unified agenda fixtures

Every event now receives a version-2 builder agenda document. Agenda items and
check-in sessions share durable mappings; a session without an exact labelled
item becomes a distinct check-in item. Event timing derives from all agenda
items. Day/item physical projections honour the saved location audience.
`pnpm supabase:local` rebuilds and reseeds the empty-event cutover; subsequent
`pnpm seed` runs reconcile the same item/session identities.

The upcoming UXathon includes an HTTPS Staff Volunteer Schedule example. Builder
reconciliation stores it in `event_staff_volunteer_schedules`; no generic resource
link or participant response includes it. Events without this fixture clear it
on reconciliation.

## Membership history fixtures

After local user reconciliation/pruning, the seed resets ledger awards only for
its fixture profile IDs and reimports their reliably dated fulfilled membership
purchases. This also undoes awards from purchases made through the UI as those
fixtures. Monthly summary triggers apply the same deltas. Undated profile
memberships do not fabricate historical grant dates. `--no-prune` retains awards;
production seeding never resets membership history. Normal account deletion
preserves awards. See [metric coverage](../../docs/admin-dashboard-statistics.md#durable-membership-history-and-all-account-majors).
