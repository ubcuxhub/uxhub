import { formatEventDateTimeLines, pacificDate } from "@/lib/date";
import type { EventDescription } from "@/lib/event-description";
import type { ParticipantLocation } from "@/lib/location";
import type { EventReminderKind } from "@/lib/supabase-helpers/event-reminders";

import { emailDetails, renderEmailCopy, type EmailCopy } from "./email-copy";
import { formatEventLocation } from "./templates";

/**
 * The reminder ticket holders get a day or two hours before an event starts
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
  /** The event's own message, the same for both reminders. */
  message?: EventDescription | null;
  /** When it is sent. The day-before reminder can go out up to 12 hours late. */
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
  // Held back past midnight, the day-before reminder is about today.
  const day = startsAt && pacificDate(now.toISOString()) === pacificDate(startsAt) ? "today" : "tomorrow";
  const title = kind === "1d" ? `See you ${day} at ${eventName}` : `${eventName} starts soon`;

  return {
    subject: title,
    heading: title,
    hubbo: "curious",
    intro: kind === "1d"
      ? `${hi}, a quick reminder that ${eventName} is ${day}. Here are the details.`
      : `${hi}, ${eventName} starts in about two hours. Here are the details.`,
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
