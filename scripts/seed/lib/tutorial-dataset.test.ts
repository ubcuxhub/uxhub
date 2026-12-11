import { describe, expect, it } from "vitest";

import { DEFAULT_MARKER_EMAILS, defaultDataset, tutorialDataset } from "../datasets.ts";
import { TUTORIAL_BACKGROUND, TUTORIAL_EVENT_SLUG } from "../data/tutorials/events.ts";
import { STAGE, TUTORIAL_STAGE_STATES } from "../data/tutorials/stages.ts";
import { TUTORIAL_ACCOUNTS, TUTORIAL_MARKER_EMAILS } from "../data/tutorials/users.ts";
import type { SeedEvent } from "../data/events.ts";
import type { SeedUser } from "../data/users.ts";
import { crowdEmailFilter, isCrowdMember } from "./crowd-recognition.ts";
import { validateSeedEvents } from "./event-model.ts";
import { resolveSeedReviewNotes } from "./review-notes.ts";
import { TUTORIAL_STAGES, type TutorialStage } from "./targets.ts";
import { classifySeedEvent, validateUserFixtures } from "./user-fixtures.ts";

// Midday in Vancouver, as a filming day would be.
const fixedNow = new Date("2026-12-07T20:00:00.000Z");

function build(stage: TutorialStage, now = fixedNow) {
  const dataset = tutorialDataset(stage);
  const events = dataset.buildEvents(now);
  const users = dataset.buildUsers(events, now);
  return { dataset, events, users };
}

function event(events: SeedEvent[], slug: string): SeedEvent {
  const found = events.find((candidate) => candidate.event.slug === slug);
  if (!found) throw new Error(`No event ${slug}`);
  return found;
}

function user(users: SeedUser[], email: string): SeedUser {
  const found = users.find((candidate) => candidate.email === email);
  if (!found) throw new Error(`No user ${email}`);
  return found;
}

function tutorialRegistration(users: SeedUser[], email: string) {
  return user(users, email).registrations.find(
    (registration) => registration.eventSlug === TUTORIAL_EVENT_SLUG
  );
}

describe("tutorial dataset", () => {
  it.each(TUTORIAL_STAGES)("stage %i passes the fixture validators", (stage) => {
    // Late at night and just after midnight in Vancouver too, where the
    // event-day stage's agenda is clamped to its day.
    for (const now of [fixedNow, new Date("2026-12-07T08:30:00.000Z"), new Date("2026-07-01T06:59:00.000Z")]) {
      const { dataset, events, users } = build(stage, now);
      expect(() => validateSeedEvents(events)).not.toThrow();
      expect(() =>
        validateUserFixtures(users, events, dataset.membershipTypes, now, dataset.crowd)
      ).not.toThrow();
      expect(() => resolveSeedReviewNotes(dataset.reviewNotes, users, now, null)).not.toThrow();
    }
  });

  it.each(TUTORIAL_STAGES.slice(1))("stage %i contains everything the stage before does", (stage) => {
    const before = build((stage - 1) as TutorialStage);
    const after = build(stage);
    const slugs = (events: SeedEvent[]) => events.map((seed) => seed.event.slug);
    const registrations = (users: SeedUser[]) =>
      users.flatMap((account) =>
        account.registrations.map((registration) => `${account.email}:${registration.eventSlug}`)
      );
    const teams = (stageTeams: typeof before.dataset.teams) =>
      stageTeams.map((team) => `${team.ownerEmail}:${team.memberEmails.join(",")}`);

    expect(slugs(after.events)).toEqual(expect.arrayContaining(slugs(before.events)));
    expect(after.users.map((account) => account.email)).toEqual(
      expect.arrayContaining(before.users.map((account) => account.email))
    );
    expect(registrations(after.users)).toEqual(expect.arrayContaining(registrations(before.users)));
    expect(teams(after.dataset.teams)).toEqual(expect.arrayContaining(teams(before.dataset.teams)));
    expect(after.dataset.reviewNotes).toEqual(expect.arrayContaining([...before.dataset.reviewNotes]));
  });

  it("describes every stage", () => {
    for (const stage of TUTORIAL_STAGES) expect(TUTORIAL_STAGE_STATES[stage]).toBeTruthy();
  });

  it("has the spec's login accounts, roles and password", () => {
    const { users } = build(9);
    const role = (email: string) => user(users, email).profile.role_access;
    const name = (email: string) => {
      const { first_name, last_name } = user(users, email).profile;
      return `${first_name} ${last_name}`;
    };

    expect(role(TUTORIAL_ACCOUNTS.admin1)).toBe("admin");
    expect(role(TUTORIAL_ACCOUNTS.admin2)).toBe("admin");
    expect(role(TUTORIAL_ACCOUNTS.manager1)).toBe("manager");
    expect(role(TUTORIAL_ACCOUNTS.manager2)).toBe("manager");
    expect(name(TUTORIAL_ACCOUNTS.admin1)).toBe("Admin 1");
    expect(name(TUTORIAL_ACCOUNTS.manager2)).toBe("Manager 2");
    expect(name(TUTORIAL_ACCOUNTS.jane)).toBe("Jane Doe");
    expect(name(TUTORIAL_ACCOUNTS.john)).toBe("John Doe");
    expect(name(TUTORIAL_ACCOUNTS.bob)).toBe("Bob Smith");
    for (const email of Object.values(TUTORIAL_ACCOUNTS)) {
      expect(user(users, email).password).toBe("123456");
    }
    const crowd = users.filter((account) => account.password === null);
    expect(crowd.length).toBeGreaterThanOrEqual(20);
    expect(crowd.length).toBeLessThanOrEqual(30);
  });

  it("uses no test-looking names or domains", () => {
    const { users, dataset } = build(9);
    for (const account of users) {
      expect(account.email).toMatch(/^[a-z0-9.-]+@example\.com$/);
      expect(account.email).not.toMatch(/crowd|test|fixture|seed|explorer|innovator|membership|non-ubc/);
      expect(`${account.profile.first_name} ${account.profile.last_name}`).not.toMatch(
        /crowd|test|fixture|seed|member|explorer|innovator/i
      );
    }
    for (const email of DEFAULT_MARKER_EMAILS) {
      expect(users.map((account) => account.email)).not.toContain(email);
    }
    // The crowd shares @example.com, so it is recognised by address alone.
    for (const account of users) {
      expect(isCrowdMember(dataset.crowd, account.email)).toBe(account.password === null);
    }
  });

  it("marks a database with accounts the other dataset never has", () => {
    const defaults = defaultDataset.buildUsers(defaultDataset.buildEvents(fixedNow), fixedNow);
    for (const email of DEFAULT_MARKER_EMAILS) {
      expect(user(defaults, email).password).not.toBeNull();
    }
    for (const stage of TUTORIAL_STAGES) {
      const { users } = build(stage);
      for (const email of TUTORIAL_MARKER_EMAILS) expect(user(users, email).password).not.toBeNull();
    }
    const defaultEmails = new Set(defaults.map((account) => account.email));
    for (const email of TUTORIAL_MARKER_EMAILS) expect(defaultEmails.has(email)).toBe(false);
  });

  it("keeps the default crowd's prune filter unchanged", () => {
    expect(crowdEmailFilter(defaultDataset.crowd)).toBe(
      "email.like.*@crowd.uxhub.test,email.like.*@crowd.ubc.ca"
    );
  });

  it("fills in past, current and draft background events", () => {
    const { events, users } = build(1);
    for (const slug of TUTORIAL_BACKGROUND.past) {
      const seed = event(events, slug);
      expect(classifySeedEvent(seed, fixedNow)).toBe("past");
      const checkedIn = users.filter((account) =>
        account.registrations.some(
          (registration) => registration.eventSlug === slug && registration.checkIns
        )
      );
      expect(checkedIn.length).toBeGreaterThan(5);
    }
    for (const slug of TUTORIAL_BACKGROUND.upcoming) {
      expect(classifySeedEvent(event(events, slug), fixedNow)).toBe("upcoming");
      expect(event(events, slug).event.status).toBe("active");
    }
    for (const slug of TUTORIAL_BACKGROUND.draft) {
      expect(event(events, slug).event.status).toBe("draft");
    }
  });

  it("follows the filming stages", () => {
    const at = (stage: TutorialStage) => build(stage);
    const emails = (users: SeedUser[]) => users.map((account) => account.email);

    // 1: background only.
    expect(at(1).events.map((seed) => seed.event.slug)).not.toContain(TUTORIAL_EVENT_SLUG);
    expect(emails(at(1).users)).not.toContain(TUTORIAL_ACCOUNTS.jane);

    // 2: the event as video 1 leaves it, Jane still to sign up.
    const two = at(2);
    const tutorial = event(two.events, TUTORIAL_EVENT_SLUG).event;
    expect(tutorial.status).toBe("active");
    expect(tutorial.teams_enabled).toBe(true);
    expect(tutorial.configured_pricing_mode).toBe("free");
    expect(event(two.events, TUTORIAL_EVENT_SLUG).applicationQuestions.length).toBeGreaterThan(0);
    expect(event(two.events, TUTORIAL_EVENT_SLUG).agendaDays?.[0].items.length).toBeGreaterThan(1);
    expect(event(two.events, TUTORIAL_EVENT_SLUG).decisionRelease).toBe("off");
    expect(emails(two.users)).not.toContain(TUTORIAL_ACCOUNTS.jane);

    // 3: Jane, set up, no membership.
    const jane3 = user(at(3).users, TUTORIAL_ACCOUNTS.jane);
    expect(jane3.profile.setup_step).toBe("done");
    expect(jane3.membershipSlug).toBeNull();

    // 4: a membership, no application.
    const four = at(4);
    expect(user(four.users, TUTORIAL_ACCOUNTS.jane).membershipSlug).toBe("explorer");
    expect(tutorialRegistration(four.users, TUTORIAL_ACCOUNTS.jane)).toBeUndefined();

    // 5: Jane's application in a queue of about eight others; John registered.
    const five = at(5);
    expect(tutorialRegistration(five.users, TUTORIAL_ACCOUNTS.jane)?.application?.status).toBe("submitted");
    const submitted = five.users.filter(
      (account) =>
        account.email !== TUTORIAL_ACCOUNTS.jane &&
        tutorialRegistration(five.users, account.email)?.application?.status === "submitted"
    );
    expect(submitted.length).toBeGreaterThanOrEqual(8);
    const john = tutorialRegistration(five.users, TUTORIAL_ACCOUNTS.john);
    expect(john?.application?.status).toBe("accepted");
    expect(john?.ticket).toBe(true);

    // 6: Jane accepted with a ticket, nobody in a team.
    const six = at(6);
    const jane6 = tutorialRegistration(six.users, TUTORIAL_ACCOUNTS.jane);
    expect(jane6?.application?.status).toBe("accepted");
    expect(jane6?.ticket).toBe(true);
    expect(six.dataset.teams).toEqual([]);

    // 7: Jane's team with John, other teams, and teamless attendees.
    const seven = at(7);
    expect(seven.dataset.teams).toContainEqual(
      expect.objectContaining({ ownerEmail: TUTORIAL_ACCOUNTS.jane, memberEmails: [TUTORIAL_ACCOUNTS.john] })
    );
    expect(seven.dataset.teams.length).toBeGreaterThan(1);
    const inTeams = new Set(seven.dataset.teams.flatMap((team) => [team.ownerEmail, ...team.memberEmails]));
    const ticketHolders = seven.users.filter((account) => tutorialRegistration(seven.users, account.email)?.ticket);
    expect(ticketHolders.some((account) => !inTeams.has(account.email))).toBe(true);
    for (const email of inTeams) {
      expect(tutorialRegistration(seven.users, email)?.ticket).toBe(true);
    }

    // 8 and 9: the same as 7.
    for (const stage of [8, 9] as const) {
      expect(at(stage).dataset.teams).toEqual(seven.dataset.teams);
      expect(at(stage).users).toEqual(seven.users);
    }
  });

  it("holds the event two weeks out with applications open until event day", () => {
    for (const stage of TUTORIAL_STAGES.filter((stage) => stage >= STAGE.tutorialEvent && stage < STAGE.eventDay)) {
      const seed = event(build(stage).events, TUTORIAL_EVENT_SLUG).event;
      const daysOut = (Date.parse(seed.starts_at!) - fixedNow.getTime()) / 86_400_000;
      expect(daysOut).toBeGreaterThan(13);
      expect(daysOut).toBeLessThan(16);
      expect(Date.parse(seed.registration_opens_at!)).toBeLessThan(fixedNow.getTime());
      expect(Date.parse(seed.registration_closes_at!)).toBeGreaterThan(fixedNow.getTime());
    }
  });

  it("has the event happening on the run day with check-in open from stage 7", () => {
    for (const now of [fixedNow, new Date("2026-12-07T08:30:00.000Z"), new Date("2026-12-08T06:00:00.000Z")]) {
      const seed = event(build(7, now).events, TUTORIAL_EVENT_SLUG);
      expect(classifySeedEvent(seed, now)).toBe("ongoing");
      const open = seed.checkInSessions.some(
        (session) => Date.parse(session.start_time!) <= now.getTime() && now.getTime() < Date.parse(session.end_time!)
      );
      expect(open).toBe(true);
      expect(Date.parse(seed.event.registration_closes_at!)).toBeLessThan(now.getTime());
    }
  });
});
