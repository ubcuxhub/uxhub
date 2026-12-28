import { descriptionText, parseEventDescription, type EventDescription } from "@/lib/event-description";

/**
 * The messages UX Hub execs add to an event's emails (docs/event-emails.md), one
 * per email, in the builder's rich text format. Null sends the standard email.
 */
export const DECISION_KINDS = ["accepted", "waitlisted", "rejected"] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];

/** The emails whose messages live in `event_email_settings`; decisions keep theirs in the application settings. */
export const SETTINGS_MESSAGE_EMAILS = ["received", "offer_reminder", "registration_confirmed", "event_reminder"] as const;
export type SettingsMessageEmail = (typeof SETTINGS_MESSAGE_EMAILS)[number];

/** Every email that takes a message. `event_reminder` has one for both reminders. */
export const MESSAGE_EMAILS = [...DECISION_KINDS, ...SETTINGS_MESSAGE_EMAILS] as const;
export type MessageEmail = (typeof MESSAGE_EMAILS)[number];

export const EMAIL_MESSAGE_LIMIT = 1000;

export function isDecisionKind(value: unknown): value is DecisionKind {
  return (DECISION_KINDS as readonly unknown[]).includes(value);
}

export function isMessageEmail(value: unknown): value is MessageEmail {
  return (MESSAGE_EMAILS as readonly unknown[]).includes(value);
}

/** A message with nothing to read (only spaces, or an empty list) counts as none. */
export function hasMessage(message: EventDescription | null | undefined): message is EventDescription {
  return !!message?.some((block) => block.spans.some((span) => span.text.trim()));
}

/** Untrusted JSON as one message: null when it is blank, undefined when it is malformed. */
export function parseEmailMessage(value: unknown): EventDescription | null | undefined {
  if (value == null) return null;
  const message = parseEventDescription(value);
  if (!message) return undefined;
  return hasMessage(message) ? message : null;
}

export function isMessageTooLong(message: EventDescription | null) {
  return !!message && descriptionText(message).length > EMAIL_MESSAGE_LIMIT;
}
