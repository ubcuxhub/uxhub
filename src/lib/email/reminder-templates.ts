import { formatEventDate, formatEventDateTimeLines, pacificDate } from "@/lib/date";
import type { EventDescription } from "@/lib/event-description";
import type { ParticipantLocation } from "@/lib/location";
import type { EventReminderKind } from "@/lib/supabase-helpers/event-reminders";

import { emailDetails, renderEmailCopy, type EmailCopy } from "./email-copy";
import { formatEventLocation } from "./templates";

/**
 * The reminders ticket holders get from a week to two hours before an event starts
 * (supabase/README.md, "Event reminder emails"): when and where, and one
 * button to the portal event page, which shows the ticket and its QR code.
 * Recipients hold a ticket, so the location is the full one, even when the
 * event hides it from people who haven't registered.
 */

export interface EventReminderEmailInput {
  kind: EventReminderKind;
  firstName: string;
  eventName: string;
  /** The portal event page, absolute. */
  eventUrl: string;
  startsAt: string;
  endsAt: string | null;
  location: ParticipantLocation | null;
  /** The event's own message, the same for every reminder. */
  message?: EventDescription | null;
  /** When it is sent, which can be late: a day-before reminder may go out on the day. */
  now?: Date;
}

/**
 * "Sat, Jan 9, 9:00 AM–7:00 PM Pacific time". A multi-day event shows its
 * first day and start time: the reminder is for that day.
 */
export function formatReminderWhen(startsAt: string | null, endsAt: string | null) {
  const [first] = formatEventDateTimeLines(startsAt, endsAt);
  return first ? `${first.day}, ${first.time} Pacific time` : null;
}

/** Where to go, as the receipt shows it, plus the street address. */
export function formatReminderWhere(location: ParticipantLocation | null) {
  if (!location) return { where: null, address: null };
  const place = formatEventLocation(location.building, location.room);
  if (location.type === "online") return { where: "Online", address: null };
  if (location.type === "hybrid") {
    return { where: place ? `${place}, or online` : "Online", address: location.address ?? null };
  }
  return { where: place || null, address: location.address ?? null };
}

function greeting(firstName: string) {
  const name = firstName.trim();
  return name ? `Hi ${name}` : "Hi there";
}

/** The subject and opening line. The earlier ones name the date, so they stay true when sent late. */
function reminderWords(kind: EventReminderKind, eventName: string, startsAt: string | null, now: Date) {
  const date = formatEventDate(startsAt, { weekday: "long", year: undefined });
  switch (kind) {
    case "1w":
      return {
        title: date ? `Coming up on ${date}: ${eventName}` : `Coming up: ${eventName}`,
        intro: `${eventName} is coming up${date ? ` on ${date}` : ""}`,
      };
    case "3d":
      return {
        title: date ? `See you on ${date} at ${eventName}` : `See you soon at ${eventName}`,
        intro: `a quick reminder that ${eventName} is ${date ? `on ${date}` : "coming up"}`,
      };
    case "1d": {
      // Held back past midnight, it is about today.
      const day = startsAt && pacificDate(now.toISOString()) === pacificDate(startsAt) ? "today" : "tomorrow";
      return { title: `See you ${day} at ${eventName}`, intro: `a quick reminder that ${eventName} is ${day}` };
    }
    case "2h": {
      const late = startsAt !== null && Date.parse(startsAt) - now.getTime() < 90 * 60_000;
      return { title: `${eventName} starts soon`, intro: `${eventName} starts ${late ? "soon" : "in about two hours"}` };
    }
  }
}

/**
 * What a reminder says, sent by `renderEventReminderEmail` and shown in the
 * event's Emails tab, where the event may have no start time yet.
 */
export function eventReminderCopy({
  kind,
  firstName,
  eventName,
  startsAt,
  endsAt,
  location,
  now = new Date(),
}: Omit<EventReminderEmailInput, "eventUrl" | "message" | "startsAt"> & { startsAt: string | null }): EmailCopy {
  const hi = greeting(firstName);
  const { where, address } = formatReminderWhere(location);
  const { title, intro } = reminderWords(kind, eventName, startsAt, now);

  return {
    subject: title,
    heading: title,
    hubbo: "curious",
    intro: `${hi}, ${intro}. Here are the details.`,
    details: emailDetails([
      { label: "When", value: formatReminderWhen(startsAt, endsAt) },
      { label: "Where", value: where },
      { label: "Address", value: address },
    ]),
    paragraphs: ["Your ticket and its QR code are on the event page. Show the code to a UX Hub exec when you check in."],
    button: "View your ticket",
  };
}

export function renderEventReminderEmail({
  eventUrl,
  message,
  ...input
}: EventReminderEmailInput): { subject: string; html: string } {
  return renderEmailCopy(eventReminderCopy(input), { message, buttonUrl: eventUrl });
}
