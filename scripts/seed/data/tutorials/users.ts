/**
 * Tutorial dataset accounts and everything they hold, by stage.
 *
 * Login accounts (password `123456`): Admin 1 and 2, Manager 1 and 2, Jane
 * Doe (from stage 3; before that she signs up on camera), John Doe and Bob
 * Smith. The crowd (`crowd.ts`) is profile-only. Background events get
 * tickets and check-ins at every stage; the tutorial event's applications,
 * tickets and check-ins follow `stages.ts`.
 */

import { encodeCheckboxResponse } from "../../../../src/lib/application-response.ts";
import { addDays, startOfUtcDay, timestamp } from "../../lib/relative-dates.ts";
import type { TutorialStage } from "../../lib/targets.ts";
import type { SeedEvent } from "../events.ts";
import {
  afterTimestamp,
  membershipPurchase,
  requireEvent,
  SEED_PASSWORD,
  studentProfile,
  ticketPriceCents,
  type MembershipSlug,
  type SeedApplication,
  type SeedRegistration,
  type SeedUser,
} from "../users.ts";
import { crowdEmail, crowdHandle, crowdProfile, crowdYear, PEOPLE } from "./crowd.ts";
import {
  TUTORIAL_AREAS,
  TUTORIAL_CHECK_IN,
  TUTORIAL_EVENT_SLUG,
  TUTORIAL_QUESTIONS,
} from "./events.ts";
import { reached, STAGE } from "./stages.ts";

export const TUTORIAL_ACCOUNTS = {
  admin1: "tutorial-admin1@example.com",
  admin2: "tutorial-admin2@example.com",
  manager1: "tutorial-manager1@example.com",
  manager2: "tutorial-manager2@example.com",
  jane: "jane.doe@example.com",
  john: "john.doe@example.com",
  bob: "bob.smith@example.com",
} as const;

/**
 * Accounts that mark a database as holding the tutorial dataset: present at
 * every stage, and never in the default dataset.
 */
export const TUTORIAL_MARKER_EMAILS: readonly string[] = [
  TUTORIAL_ACCOUNTS.admin1,
  TUTORIAL_ACCOUNTS.admin2,
  TUTORIAL_ACCOUNTS.manager1,
  TUTORIAL_ACCOUNTS.manager2,
];

/** Jane's details, as she enters them on camera in videos 2 and 3. */
export const JANE_PROFILE = {
  firstName: "Jane",
  lastName: "Doe",
  phone: "6045550301",
  pronouns: "she/her",
  studentNumber: 38_251_467,
  faculty: "Faculty of Arts",
  major: "Cognitive Systems",
  year: "2" as const,
  interests: ["UX research", "Interaction design"],
  membership: "explorer" as MembershipSlug,
};

/** Jane's answers to the tutorial event's questions (video 4). */
export const JANE_ANSWERS = {
  [TUTORIAL_QUESTIONS.year]: "2",
  [TUTORIAL_QUESTIONS.area]: encodeCheckboxResponse(["User research", "Prototyping"]),
  [TUTORIAL_QUESTIONS.why]:
    "I have done user interviews in class but never taken an idea all the way to a prototype with a team. I want to practise that under a real deadline.",
};

/** Jane's team on the tutorial event (video 6), which John joins. */
export const JANE_TEAM_NAME = "Sticky Notes";

/** Crowd applicants to the tutorial event, by position in `PEOPLE`. */
export const TUTORIAL_APPLICANTS = [0, 2, 5, 8, 11, 14, 17, 20, 22];
/** From stage 7: the first seven accepted with tickets, then one each of these. */
const EVENT_DAY_ACCEPTED = 7;
const EVENT_DAY_WAITLISTED = 20;
const EVENT_DAY_REJECTED = 22;
/** From stage 7: the first three accepted applicants are already checked in. */
const EVENT_DAY_CHECKED_IN = 3;

/** Crowd tickets on the background events, by position in `PEOPLE`. */
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, offset) => from + offset);
const BACKGROUND_TICKETS: Record<string, { people: number[]; absent: number[] }> = {
  "welcome-back-social": { people: range(0, 17), absent: [4, 9, 15] },
  "intro-to-figma": { people: range(2, 15), absent: [7] },
  "portfolio-critique-night": { people: range(5, 20), absent: [11, 18] },
  "industry-panel": { people: range(4, 23), absent: [6, 13, 22] },
  "design-systems-talk": { people: [0, 3, 6, 9, 12, 15, 18, 21], absent: [] },
  "accessibility-workshop": { people: [1, 4, 7, 10, 13], absent: [] },
};

const WHY = [
  "I want a portfolio project that goes from research to a tested prototype, not just polished screens.",
  "My classes are mostly solo work. I want to see how a design team splits up a problem in one day.",
  "I am switching into UX from engineering and want to practise the research half properly.",
  "I can design, but I freeze when presenting. A short pitch to judges is exactly the practice I need.",
  "I liked the Figma workshop and want to use what I learned on a real brief.",
  "I want to meet other students who care about design and maybe find people to build things with.",
];

function pick<T>(pool: readonly T[], index: number): T {
  return pool[index % pool.length];
}

interface Login {
  email: string;
  first: string;
  last: string;
  role: "basic" | "admin" | "manager";
  membership: MembershipSlug | null;
  studentNumber: number;
  faculty: string;
  major: string;
  year: "1" | "2" | "3" | "4" | "5+";
  pronouns: string;
  phone: string;
  interests: string[];
}

function loginUser(login: Login, membershipBoughtAt: string): SeedUser {
  const handle = login.email.split("@")[0];
  return {
    email: login.email,
    password: SEED_PASSWORD,
    membershipSlug: login.membership,
    fullEventHistory: false,
    profile: studentProfile({
      firstName: login.first,
      lastName: login.last,
      phone: login.phone,
      pronouns: login.pronouns,
      role: login.role,
      interests: login.interests,
      studentNumber: login.studentNumber,
      faculty: login.faculty,
      major: login.major,
      year: login.year,
    }),
    purchases: login.membership
      ? [membershipPurchase(`tutorial:${handle}`, login.membership, membershipBoughtAt)]
      : [],
    registrations: [],
  };
}

export function buildTutorialUsers(
  events: SeedEvent[],
  now: Date,
  stage: TutorialStage
): SeedUser[] {
  const today = startOfUtcDay(now);
  const staff = (email: string, first: string, last: string, role: Login["role"], index: number) =>
    loginUser(
      {
        email,
        first,
        last,
        role,
        membership: null,
        studentNumber: 39_000_000 + index * 104_729,
        faculty: "Faculty of Arts",
        major: "Design",
        year: "4",
        pronouns: "they/them",
        phone: `604555031${index}`,
        interests: ["Community building", "Interaction design"],
      },
      ""
    );

  const users: SeedUser[] = [
    staff(TUTORIAL_ACCOUNTS.admin1, "Admin", "1", "admin", 1),
    staff(TUTORIAL_ACCOUNTS.admin2, "Admin", "2", "admin", 2),
    staff(TUTORIAL_ACCOUNTS.manager1, "Manager", "1", "manager", 3),
    staff(TUTORIAL_ACCOUNTS.manager2, "Manager", "2", "manager", 4),
    loginUser(
      {
        email: TUTORIAL_ACCOUNTS.john,
        first: "John",
        last: "Doe",
        role: "basic",
        membership: "explorer",
        studentNumber: 38_407_219,
        faculty: "Faculty of Science",
        major: "Computer Science",
        year: "3",
        pronouns: "he/him",
        phone: "6045550302",
        interests: ["Prototyping", "Front-end development"],
      },
      timestamp(addDays(today, -40), 18)
    ),
    loginUser(
      {
        email: TUTORIAL_ACCOUNTS.bob,
        first: "Bob",
        last: "Smith",
        role: "basic",
        membership: "explorer",
        studentNumber: 38_563_081,
        faculty: "Sauder School of Business",
        major: "Business Technology Management",
        year: "4",
        pronouns: "he/him",
        phone: "6045550303",
        interests: ["Product strategy", "Service design"],
      },
      timestamp(addDays(today, -60), 18)
    ),
  ];

  const tutorialEvent = events.find((event) => event.event.slug === TUTORIAL_EVENT_SLUG);
  const opens = tutorialEvent?.event.registration_opens_at ?? "";

  if (reached(stage, STAGE.jane)) {
    users.push(
      loginUser(
        {
          email: TUTORIAL_ACCOUNTS.jane,
          first: JANE_PROFILE.firstName,
          last: JANE_PROFILE.lastName,
          role: "basic",
          membership: reached(stage, STAGE.janeMember) ? JANE_PROFILE.membership : null,
          studentNumber: JANE_PROFILE.studentNumber,
          faculty: JANE_PROFILE.faculty,
          major: JANE_PROFILE.major,
          year: JANE_PROFILE.year,
          pronouns: JANE_PROFILE.pronouns,
          phone: JANE_PROFILE.phone,
          interests: JANE_PROFILE.interests,
        },
        // Video 3, the day before she applies.
        afterTimestamp(opens, 5 * 24 * 60)
      )
    );
  }

  const crowd: SeedUser[] = PEOPLE.map((person, index) => ({
    email: crowdEmail(person),
    password: null,
    membershipSlug: person.membership,
    fullEventHistory: false,
    profile: crowdProfile(person, index),
    purchases: person.membership
      ? [
          membershipPurchase(
            `tutorial:${crowdHandle(person)}`,
            person.membership,
            timestamp(addDays(today, -(20 + index * 3)), 18)
          ),
        ]
      : [],
    registrations: [],
  }));
  users.push(...crowd);

  const byEmail = new Map(users.map((user) => [user.email, user]));
  const account = (email: string) => {
    const user = byEmail.get(email);
    if (!user) throw new Error(`No tutorial account ${email}`);
    return user;
  };

  /** A completed purchase behind every ticket, free ones included. */
  const buyTicket = (user: SeedUser, event: SeedEvent, createdAt: string) => {
    const handle = user.email.split("@")[0];
    const isMember = Boolean(user.membershipSlug);
    const amountCents = ticketPriceCents(event, isMember);
    const key = `seed:tutorial:event:${handle}:${event.event.slug}`;
    user.purchases.push({
      amountCents,
      createdAt,
      eventSlug: event.event.slug,
      fulfilledAt: afterTimestamp(createdAt, 1),
      idempotencyKey: key,
      kind: "event_ticket",
      ...(amountCents > 0 ? { squarePaymentId: `seed:tutorial:payment:${handle}:${event.event.slug}` } : {}),
      status: "completed",
    });
    return key;
  };

  /* ── Background events ── */
  const ticket = (user: SeedUser, event: SeedEvent, position: number, checkedIn: boolean) => {
    const createdAt = afterTimestamp(event.event.registration_opens_at!, (position + 1) * 5 * 60);
    const door = event.checkInSessions[0];
    const registration: SeedRegistration = {
      eventSlug: event.event.slug,
      ticket: true,
      purchaseKey: buyTicket(user, event, createdAt),
    };
    if (checkedIn) {
      registration.checkIns = { [door.name]: afterTimestamp(door.start_time!, 2 + position * 3) };
    }
    user.registrations.push(registration);
  };

  for (const [slug, plan] of Object.entries(BACKGROUND_TICKETS)) {
    const event = requireEvent(events, slug);
    const past = Date.parse(event.event.ends_at!) < now.getTime();
    plan.people.forEach((index, position) => {
      ticket(crowd[index], event, position, past && !plan.absent.includes(index));
    });
  }
  ticket(account(TUTORIAL_ACCOUNTS.john), requireEvent(events, "welcome-back-social"), 20, true);
  ticket(account(TUTORIAL_ACCOUNTS.bob), requireEvent(events, "industry-panel"), 22, true);

  /* ── The tutorial event ── */
  if (!tutorialEvent || !reached(stage, STAGE.applications)) return users;

  const eventDay = reached(stage, STAGE.eventDay);
  const door = tutorialEvent.checkInSessions.find((session) => session.name === TUTORIAL_CHECK_IN)!;

  const apply = (
    user: SeedUser,
    submittedAt: string,
    responses: Record<string, string>,
    decision: "submitted" | "waitlisted" | "rejected" | "registered",
    ticketAfterMinutes: number,
    checkInAfterMinutes?: number
  ) => {
    const application: SeedApplication = { status: "submitted", submittedAt };
    const registration: SeedRegistration = {
      eventSlug: TUTORIAL_EVENT_SLUG,
      ticket: decision === "registered",
      application,
      responses,
    };
    if (decision === "registered") {
      application.status = "accepted";
      application.offerExpiresAt = afterTimestamp(submittedAt, 7 * 24 * 60);
      registration.purchaseKey = buyTicket(
        user,
        tutorialEvent,
        afterTimestamp(submittedAt, ticketAfterMinutes)
      );
      if (checkInAfterMinutes !== undefined) {
        // Never later than the run, however soon after the doors it is.
        const checkedIn = Math.min(
          Date.parse(afterTimestamp(door.start_time!, checkInAfterMinutes)),
          now.getTime() - 60_000
        );
        registration.checkIns = { [door.name]: new Date(checkedIn).toISOString() };
      }
    } else {
      application.status = decision;
    }
    user.registrations.push(registration);
  };

  // John was accepted before filming started (video 6 needs a second ticket).
  apply(
    account(TUTORIAL_ACCOUNTS.john),
    afterTimestamp(opens, 3 * 60),
    {
      [TUTORIAL_QUESTIONS.year]: "3",
      [TUTORIAL_QUESTIONS.area]: encodeCheckboxResponse(["Prototyping", "Presenting"]),
      [TUTORIAL_QUESTIONS.why]: pick(WHY, 4),
    },
    "registered",
    24 * 60
  );

  TUTORIAL_APPLICANTS.forEach((index, position) => {
    const person = PEOPLE[index];
    const decision = !eventDay
      ? "submitted"
      : position < EVENT_DAY_ACCEPTED
        ? "registered"
        : index === EVENT_DAY_WAITLISTED
          ? "waitlisted"
          : index === EVENT_DAY_REJECTED
            ? "rejected"
            : "submitted";
    apply(
      crowd[index],
      afterTimestamp(opens, (position + 1) * 7 * 60),
      {
        [TUTORIAL_QUESTIONS.year]: crowdYear(person),
        [TUTORIAL_QUESTIONS.area]: encodeCheckboxResponse([
          pick(TUTORIAL_AREAS, index),
          pick(TUTORIAL_AREAS, index + 2),
        ]),
        [TUTORIAL_QUESTIONS.why]: pick(WHY, index),
      },
      decision,
      24 * 60,
      eventDay && position < EVENT_DAY_CHECKED_IN ? 4 + position * 4 : undefined
    );
  });

  // Jane applied the day before video 5 and was accepted on camera.
  apply(
    account(TUTORIAL_ACCOUNTS.jane),
    afterTimestamp(opens, 6 * 24 * 60),
    JANE_ANSWERS,
    reached(stage, STAGE.janeAccepted) ? "registered" : "submitted",
    3 * 60
  );

  return users;
}
