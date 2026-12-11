/**
 * Tutorial dataset events: background events that make the dashboard, search
 * and event lists look lived in, and the tutorial event the videos follow.
 *
 * Background (every stage): four past events with attendees and check-ins,
 * two upcoming published events, one draft. The tutorial event
 * (`TUTORIAL_EVENT_SLUG`) exists from stage 2, exactly as video 1 creates it;
 * its field values are written out in docs/tutorial-filming.md, so keep the
 * two in step. Dates stay relative to the run, as in the default dataset.
 */

import { seedDateLocation, seedEventProjection } from "../../lib/builder-settings.ts";
import { addDays, pacificTimestamp } from "../../lib/relative-dates.ts";
import type { TutorialStage } from "../../lib/targets.ts";
import type { SeedEvent } from "../events.ts";
import {
  pacificToday,
  reached,
  STAGE,
  TUTORIAL_EVENT_MINUTES,
  tutorialEventSchedule,
  wallTime,
} from "./stages.ts";

export const TUTORIAL_EVENT_SLUG = "design-challenge";

/** The tutorial event's application questions, as video 1 types them. */
export const TUTORIAL_QUESTIONS = {
  year: "What year of study are you in?",
  area: "Which area do you most want to work on?",
  why: "Why do you want to join the Design Challenge?",
} as const;

export const TUTORIAL_AREAS = [
  "User research",
  "Visual design",
  "Prototyping",
  "Presenting",
] as const;

export const TUTORIAL_YEARS = ["1", "2", "3", "4", "5+", "Not a student"] as const;

/**
 * The tutorial event's agenda, as minutes after the door opens. Door check-in
 * runs the whole day, so an attendee can be checked in whenever they arrive.
 */
export const TUTORIAL_AGENDA = [
  { title: "Welcome and challenge brief", from: 30, to: 60 },
  { title: "Research sprint", from: 60, to: 150 },
  { title: "Lunch", from: 150, to: 195 },
  { title: "Prototype sprint", from: 195, to: 315 },
  { title: "Presentations and judging", from: 315, to: TUTORIAL_EVENT_MINUTES },
] as const;

export const TUTORIAL_CHECK_IN = "Door check-in";

type Draft = Omit<SeedEvent, "event"> & {
  event: SeedEvent["event"] & { short_description: string };
};

/** One-day event window in Vancouver wall-clock time. */
function oneDay(day: Date, start: string, end: string) {
  return {
    starts_at: pacificTimestamp(day, start),
    ends_at: pacificTimestamp(day, end),
  };
}

/** Registration from `opens` 9:00 to `closes` 23:59, Vancouver time. */
function registrationWindow(opens: Date, closes: Date) {
  return {
    registration_opens_at: pacificTimestamp(opens, "09:00"),
    registration_closes_at: pacificTimestamp(closes, "23:59"),
  };
}

function doorCheckIn(day: Date, start: string, end: string) {
  return [
    {
      name: TUTORIAL_CHECK_IN,
      start_time: pacificTimestamp(day, start),
      end_time: pacificTimestamp(day, end),
    },
  ];
}

/** The operational columns every seeded event carries (see data/events.ts). */
function finish(draft: Draft): SeedEvent {
  const price = Number(draft.event.regular_price);
  const seed: SeedEvent = {
    ...draft,
    event: {
      status: "active" as const,
      ...draft.event,
      description_rich: null,
      configured_slug: draft.event.slug,
      configured_marketing_mode: "hosted",
      configured_marketing_url: null,
      configured_pricing_mode: price === 0 ? "free" : "paid",
      configured_price: price,
      pricing_policy: "figma",
      member_price: 0,
    },
  };
  seed.dateLocation = seedDateLocation(seed) ?? undefined;
  Object.assign(seed.event, seedEventProjection(seed));
  return seed;
}

/** The tutorial event, as video 1 creates it, at the stage's dates. */
function tutorialEvent(now: Date, stage: TutorialStage): Draft {
  const { day, startMinutes, opens, closes } = tutorialEventSchedule(now, stage);
  const at = (offset: number) => wallTime(startMinutes + offset);
  return {
    event: {
      name: "UX Hub Design Challenge",
      slug: TUTORIAL_EVENT_SLUG,
      short_description: "Team up and design a solution in one day.",
      description:
        "Spend a day working in a small team on a real campus design problem. You get the brief in the morning, research and sketch with mentors, build a clickable prototype in the afternoon, and present it to a panel of judges. Open to every experience level: apply on your own or with friends.",
      regular_price: 0,
      member_price: 0,
      location_building: "AMS Nest",
      location_room: "Room 2306",
      location_address_url: "https://maps.app.goo.gl/9x8k2Qm4Zt6bXQ5s7",
      ...oneDay(day, at(0), at(TUTORIAL_EVENT_MINUTES)),
      max_capacity: 40,
      ...registrationWindow(opens, closes),
      teams_enabled: true,
      min_team_size: 2,
      max_team_size: 4,
      team_deadline: null,
    },
    imageKey: "5.png",
    bannerKey: "banner-3.png",
    agendaDays: [
      {
        date: day,
        title: "Challenge day",
        items: TUTORIAL_AGENDA.map((item) => ({
          title: item.title,
          start: at(item.from),
          end: at(item.to),
        })),
      },
    ],
    checkInSessions: doorCheckIn(day, at(0), at(TUTORIAL_EVENT_MINUTES)),
    applicationQuestions: [
      {
        question: TUTORIAL_QUESTIONS.year,
        response_type: "multiple_choice",
        is_required: true,
        response_options: [...TUTORIAL_YEARS],
      },
      {
        question: TUTORIAL_QUESTIONS.area,
        response_type: "checkbox",
        is_required: true,
        response_options: [...TUTORIAL_AREAS],
      },
      {
        question: TUTORIAL_QUESTIONS.why,
        response_type: "long_text",
        is_required: true,
        max_char_limit: 500,
      },
    ],
    decisionRelease: "off",
  };
}

/** Slugs of the background events, by what they are for. */
export const TUTORIAL_BACKGROUND = {
  past: ["welcome-back-social", "intro-to-figma", "portfolio-critique-night", "industry-panel"],
  upcoming: ["design-systems-talk", "accessibility-workshop"],
  draft: ["spring-showcase"],
} as const;

export function buildTutorialEvents(now: Date, stage: TutorialStage): SeedEvent[] {
  const today = pacificToday(now);
  const day = (offset: number) => addDays(today, offset);

  const background: Draft[] = [
    /* ── Past ── */
    {
      event: {
        name: "Welcome Back Social",
        slug: "welcome-back-social",
        short_description: "Meet the club at the start of term.",
        description:
          "Kick off the term with snacks, games and the people behind UX Hub. Find out what the club runs this year, meet other students interested in design, and sign up for the events you want to hear about.",
        regular_price: 0,
        member_price: 0,
        location_building: "AMS Nest",
        location_room: "Great Hall",
        location_address_url: "https://maps.app.goo.gl/9x8k2Qm4Zt6bXQ5s7",
        ...oneDay(day(-75), "17:30", "19:30"),
        max_capacity: 80,
        ...registrationWindow(day(-117), day(-76)),
        header_colour: "#325DC4",
      },
      imageKey: "1.png",
      checkInSessions: doorCheckIn(day(-75), "17:15", "19:30"),
      applicationQuestions: [],
    },
    {
      event: {
        name: "Intro to Figma Workshop",
        slug: "intro-to-figma",
        short_description: "Build your first clickable Figma flow.",
        description:
          "Two hours from a blank canvas to a clickable prototype: frames, auto layout, components and just enough prototyping to share a flow. Bring a laptop; every table has a facilitator.",
        regular_price: 5,
        member_price: 0,
        location_building: "Irving K. Barber Learning Centre",
        location_room: "Room 182",
        location_address_url: "https://maps.app.goo.gl/Hq2nT7vYw4Lr9Kc81",
        ...oneDay(day(-50), "18:00", "20:00"),
        max_capacity: 30,
        ...registrationWindow(day(-92), day(-51)),
      },
      imageKey: "6.png",
      bannerKey: "banner-1.png",
      checkInSessions: doorCheckIn(day(-50), "17:45", "20:00"),
      applicationQuestions: [],
    },
    {
      event: {
        name: "Portfolio Critique Night",
        slug: "portfolio-critique-night",
        short_description: "Get feedback on your portfolio.",
        description:
          "Bring your portfolio, on a laptop or printed, and get twenty minutes of honest feedback from working designers. Come with one question you want answered.",
        regular_price: 0,
        member_price: 0,
        location_building: "Buchanan Building",
        location_room: "Room D218",
        location_address_url: "https://maps.app.goo.gl/Bq7Rz3Nw9Lt2Kd5m8",
        ...oneDay(day(-28), "18:00", "20:30"),
        max_capacity: 40,
        ...registrationWindow(day(-70), day(-29)),
        header_colour: "#0F7B6C",
      },
      imageKey: "2.png",
      checkInSessions: doorCheckIn(day(-28), "17:45", "20:30"),
      applicationQuestions: [],
    },
    {
      event: {
        name: "Industry Panel: Breaking into UX",
        slug: "industry-panel",
        short_description: "Hear how designers got their first job.",
        description:
          "Four designers from Vancouver studios talk about their first year in industry: how they found the role, what surprised them, and what they look for in a junior portfolio. Questions from the audience to close.",
        regular_price: 0,
        member_price: 0,
        location_building: "Henry Angus Building",
        location_room: "Room 241",
        location_address_url: "https://maps.app.goo.gl/Xk4mP2rT8wQ6nB3v1",
        ...oneDay(day(-10), "17:00", "19:00"),
        max_capacity: 60,
        ...registrationWindow(day(-52), day(-11)),
      },
      imageKey: "4.png",
      checkInSessions: doorCheckIn(day(-10), "16:45", "19:00"),
      applicationQuestions: [],
    },

    /* ── Upcoming, published ── */
    {
      event: {
        name: "Design Systems Talk",
        slug: "design-systems-talk",
        short_description: "Learn how teams build design systems.",
        description:
          "A product designer and a front-end developer walk through how their team builds and maintains a design system: tokens, components, documentation, and getting people to actually use it.",
        regular_price: 0,
        member_price: 0,
        location_building: "Irving K. Barber Learning Centre",
        location_room: "Room 261",
        location_address_url: "https://maps.app.goo.gl/Hq2nT7vYw4Lr9Kc81",
        ...oneDay(day(21), "17:30", "19:00"),
        max_capacity: 50,
        ...registrationWindow(day(-14), day(20)),
      },
      imageKey: "3.png",
      bannerKey: "banner-2.png",
      checkInSessions: doorCheckIn(day(21), "17:15", "19:00"),
      applicationQuestions: [],
    },
    {
      event: {
        name: "Accessibility Workshop",
        slug: "accessibility-workshop",
        short_description: "Find and fix accessibility barriers.",
        description:
          "Bring a project and audit it against WCAG with screen readers, contrast checkers and keyboard-only passes. You leave with a short list of what to fix first.",
        regular_price: 8,
        member_price: 0,
        location_building: "Neville Scarfe Building",
        location_room: "Room 204",
        location_address_url: "https://maps.app.goo.gl/vNq7CkS3Wm2hZr4A9",
        ...oneDay(day(35), "13:00", "16:00"),
        max_capacity: 25,
        ...registrationWindow(day(-14), day(33)),
        header_colour: "#7A4DC4",
      },
      imageKey: "2.png",
      checkInSessions: doorCheckIn(day(35), "12:45", "16:00"),
      applicationQuestions: [],
    },

    /* ── Draft ── */
    {
      event: {
        name: "Spring Showcase",
        slug: "spring-showcase",
        status: "draft",
        short_description: "Share your work and meet other designers.",
        description:
          "An evening showcase of student design work from the year: posters, prototypes and short demos, with time to talk to the people who made them. Still being planned.",
        regular_price: 0,
        member_price: 0,
        location_building: "AMS Nest",
        location_room: "Great Hall",
        location_address_url: "https://maps.app.goo.gl/9x8k2Qm4Zt6bXQ5s7",
        ...oneDay(day(120), "18:00", "21:00"),
        max_capacity: 100,
        ...registrationWindow(day(90), day(119)),
      },
      imageKey: "4.png",
      checkInSessions: doorCheckIn(day(120), "17:45", "21:00"),
      applicationQuestions: [],
    },
  ];

  const drafts = reached(stage, STAGE.tutorialEvent)
    ? [...background, tutorialEvent(now, stage)]
    : background;
  return drafts.map(finish);
}
