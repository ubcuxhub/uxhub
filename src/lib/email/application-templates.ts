import { formatEventDate, formatEventTime } from "@/lib/date";
import type { ApplicationEmailKind } from "@/lib/supabase-helpers/application-emails";
import { hasMessage, isDecisionKind } from "@/lib/decision-messages";
import type { EventDescription } from "@/lib/event-description";

import { ctaButton, escapeHtml, renderEmailLayout, type HubboEmotion } from "./layout";
import { renderRichTextHtml } from "./rich-text";

/**
 * The emails applicants get: `received` right after they submit, and the
 * decision emails once their decision is released and a day before an offer
 * runs out (docs/event-states.md, "Application emails"). The copy is fixed and
 * says what the portal already shows; execs can add a message to a decision.
 */

export interface ApplicationEmailInput {
  /** `received` is sent on submit; the rest by the scheduled decision job. */
  kind: ApplicationEmailKind | "received";
  firstName: string;
  eventName: string;
  /**
   * Absolute: the portal event page, or for `received` the application page,
   * which shows a submitted application read-only.
   */
  eventUrl: string;
  /** The offer deadline, for an acceptance or a reminder. */
  offerExpiresAt: string | null;
  /**
   * For `received`: when decisions are released, if that is still ahead.
   * Null or absent when it isn't set.
   */
  decisionsReleaseAt?: string | null;
  /** The event's own message for this decision. Ignored for other emails. */
  message?: EventDescription | null;
}

/** "Wed, Nov 25, 2026 at 11:45 PM Pacific time". */
export function formatOfferDeadline(value: string) {
  const date = formatEventDate(value, { weekday: "short", month: "short" });
  const time = formatEventTime(value);
  return time ? `${date} at ${time} Pacific time` : `${date}`;
}

function paragraph(text: string) {
  return `<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#4b5563;">${escapeHtml(text)}</p>`;
}

function greeting(firstName: string) {
  const name = firstName.trim();
  return name ? `Hi ${name}` : "Hi there";
}

/** An email's fixed words, in reading order. The builder shows the same ones. */
export interface ApplicationEmailCopy {
  subject: string;
  heading: string;
  hubbo?: HubboEmotion;
  intro: string;
  /** Below the intro and any custom message. */
  paragraphs: string[];
  /** The button to `eventUrl`, last. */
  button?: string;
}

/**
 * What each email says. `renderApplicationEmail` sends it and the builder's
 * Decision emails card shows it around the message box, so the two can't
 * drift apart.
 */
export function applicationEmailCopy({
  kind,
  firstName,
  eventName,
  offerExpiresAt,
  decisionsReleaseAt = null,
  hasCustomMessage = false,
}: Pick<ApplicationEmailInput, "kind" | "firstName" | "eventName" | "offerExpiresAt" | "decisionsReleaseAt"> & {
  /** A custom message stands in for a rejection's closing words. */
  hasCustomMessage?: boolean;
}): ApplicationEmailCopy {
  const hi = greeting(firstName);
  const deadline = offerExpiresAt ? formatOfferDeadline(offerExpiresAt) : null;

  switch (kind) {
    case "received": {
      const releaseDate = formatEventDate(decisionsReleaseAt, { weekday: "short", month: "short" });
      return {
        subject: `We received your application to ${eventName}`,
        heading: "Application received",
        hubbo: "thinking",
        intro: `${hi}, thanks for applying to ${eventName}. We’ve received your application.`,
        paragraphs: [
          releaseDate
            ? `UX Hub execs will review it, and you’ll hear from us by ${releaseDate}.`
            : "UX Hub execs will review it and let you know.",
          "You can’t edit your answers now that you’ve submitted, but you can still view them.",
        ],
        button: "View your application",
      };
    }
    case "accepted":
      return {
        subject: `You’re in: ${eventName}`,
        heading: `You’re accepted to ${eventName}`,
        hubbo: "excited",
        intro: `${hi}, congratulations! Your application to ${eventName} was accepted.`,
        paragraphs: [
          deadline
            ? `Confirm your spot in the portal by ${deadline}. If you don’t confirm in time, you may lose your spot.`
            : "Confirm your spot in the portal. If you don’t confirm in time, you may lose your spot.",
        ],
        button: "Confirm your spot",
      };
    case "waitlisted":
      return {
        subject: `You’re on the waitlist for ${eventName}`,
        heading: "You’re on the waitlist",
        hubbo: "resting",
        intro: `${hi}, thanks for applying to ${eventName}. You’re on the waitlist for now.`,
        paragraphs: ["If a spot opens up, it’ll show on the event page in the portal."],
        button: "View the event",
      };
    case "rejected":
      return {
        subject: `Your application to ${eventName}`,
        heading: "Thanks for applying",
        intro: `${hi}, thank you for applying to ${eventName}. We weren’t able to offer you a spot this time.`,
        paragraphs: hasCustomMessage
          ? []
          : [
              "We know this isn’t the news you hoped for, and we’re grateful you applied. Keep an eye out for upcoming events. We’d love to see you at the next one.",
            ],
      };
    case "offer_reminder":
      return {
        subject: `Reminder: confirm your spot at ${eventName}`,
        heading: "Your spot is waiting",
        hubbo: "curious",
        intro: `${hi}, your offer for ${eventName} runs out in less than a day.`,
        paragraphs: [
          deadline
            ? `Confirm your spot in the portal by ${deadline}. If you don’t confirm in time, you may lose your spot.`
            : "Confirm your spot in the portal soon. If you don’t confirm in time, you may lose your spot.",
        ],
        button: "Confirm your spot",
      };
  }
}

export function renderApplicationEmail({
  eventUrl,
  message = null,
  ...input
}: ApplicationEmailInput): { subject: string; html: string } {
  const custom = isDecisionKind(input.kind) && hasMessage(message) ? renderRichTextHtml(message) : "";
  const copy = applicationEmailCopy({ ...input, hasCustomMessage: custom !== "" });

  return {
    subject: copy.subject,
    html: renderEmailLayout({
      heading: copy.heading,
      hubbo: copy.hubbo,
      intro: copy.intro,
      body: [
        custom,
        ...copy.paragraphs.map(paragraph),
        // The URL is built from our own origin and an encoded slug; escaping
        // it keeps the attribute well formed whatever it holds.
        copy.button ? ctaButton({ label: copy.button, url: escapeHtml(eventUrl) }) : "",
      ].join(""),
    }),
  };
}

/** The portal event page for `slug` on `origin` ("https://www.ubcuxhub.ca"). */
export function portalEventUrl(origin: string, slug: string) {
  return `${origin}/portal/events/${encodeURIComponent(slug)}`;
}

/**
 * The event's application page: read-only once submitted, and a redirect to
 * the event page once a decision is released.
 */
export function portalApplicationUrl(origin: string, slug: string) {
  return `${portalEventUrl(origin, slug)}/apply`;
}
