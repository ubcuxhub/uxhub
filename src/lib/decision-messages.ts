import { descriptionText, parseEventDescription, type EventDescription } from "@/lib/event-description";

/**
 * The messages UX Hub execs add to an event's decision emails
 * (docs/event-states.md, "Application emails"), one per decision, in the
 * builder's rich text format. Null sends the standard email.
 */
export const DECISION_KINDS = ["accepted", "waitlisted", "rejected"] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];
export type DecisionMessages = Record<DecisionKind, EventDescription | null>;

export const DECISION_MESSAGE_LIMIT = 1000;

export const EMPTY_DECISION_MESSAGES: DecisionMessages = { accepted: null, waitlisted: null, rejected: null };

export function isDecisionKind(value: unknown): value is DecisionKind {
  return (DECISION_KINDS as readonly unknown[]).includes(value);
}

/** A message with nothing to read (only spaces, or an empty list) counts as none. */
export function hasMessage(message: EventDescription | null | undefined): message is EventDescription {
  return !!message?.some((block) => block.spans.some((span) => span.text.trim()));
}

/** Untrusted JSON as one message: null when it is blank, undefined when it is malformed. */
export function parseDecisionMessage(value: unknown): EventDescription | null | undefined {
  if (value == null) return null;
  const message = parseEventDescription(value);
  if (!message) return undefined;
  return hasMessage(message) ? message : null;
}

/** Untrusted JSON as all three messages, or null when any is malformed. */
export function parseDecisionMessages(value: unknown): DecisionMessages | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const messages = { ...EMPTY_DECISION_MESSAGES };
  for (const kind of DECISION_KINDS) {
    const message = parseDecisionMessage((value as Record<string, unknown>)[kind]);
    if (message === undefined) return null;
    messages[kind] = message;
  }
  return messages;
}

export function isMessageTooLong(message: EventDescription | null) {
  return !!message && descriptionText(message).length > DECISION_MESSAGE_LIMIT;
}
