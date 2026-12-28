import { formatEventDate, formatEventTime } from "@/lib/date";
import type { EventDescription } from "@/lib/event-description";
import { formatCents } from "@/lib/money";
import type { EventRow, MembershipTypeRow, PurchaseRow } from "@/lib/supabase/models";

import { detailRow, emailDetails, renderEmailCopy, type EmailCopy } from "./email-copy";
import { renderEmailLayout } from "./layout";

/** "Orchard Commons 1001": a building and room, either of which may be blank. */
export function formatEventLocation(
  building: string | null | undefined,
  room: string | null | undefined,
) {
  return [building, room].filter(Boolean).join(" ");
}

export function renderMembershipConfirmationEmail({
  expiresAt,
  membershipType,
  purchase,
  userName,
}: {
  /**
   * The member's effective expiry, already capped by the club-wide term end.
   * Null when it could not be read, in which case the email falls back to the
   * general "a year from purchase" wording rather than naming a wrong date.
   */
  expiresAt?: string | null;
  membershipType: Pick<MembershipTypeRow, "name">;
  purchase: Pick<
    PurchaseRow,
    "amount_cents" | "created_at" | "currency" | "id"
  >;
  userName: string;
}) {
  const expiryDate = formatEventDate(expiresAt);
  const details = [
    detailRow("Membership", membershipType.name),
    detailRow("Amount paid", formatCents(purchase.amount_cents, { currency: purchase.currency })),
    detailRow("Purchased on", formatEventDate(purchase.created_at)),
    detailRow("Expires on", expiryDate),
    detailRow("Order ID", purchase.id),
  ].join("");

  return {
    html: renderEmailLayout({
      heading: "Your UX Hub membership is active",
      hubbo: "proud",
      intro: `Hi ${userName}, thanks for joining. Your ${membershipType.name} membership is confirmed and active ${
        expiryDate ? `until ${expiryDate}` : "for the next year"
      }.`,
      body: `<table role="presentation" cellpadding="0" cellspacing="0">${details}</table>`,
    }),
    subject: `Your ${membershipType.name} membership is confirmed`,
  };
}

type ConfirmationEvent = Pick<
  EventRow,
  | "ends_at"
  | "location_address"
  | "location_address_url"
  | "location_building"
  | "location_room"
  | "name"
  | "starts_at"
>;

/**
 * What a ticket's confirmation says, sent by `renderEventConfirmationEmail` and
 * shown in the event's Emails tab.
 */
export function eventConfirmationCopy({
  event,
  purchase,
  userName,
}: {
  event: ConfirmationEvent;
  purchase: Pick<PurchaseRow, "amount_cents" | "currency" | "id">;
  userName: string;
}): EmailCopy {
  const timeRange = [
    formatEventTime(event.starts_at),
    formatEventTime(event.ends_at),
  ]
    .filter(Boolean)
    .join(" – ");
  const mapUrl = event.location_address_url;

  return {
    subject: `You’re registered for ${event.name}`,
    heading: "You’re registered",
    hubbo: "excited",
    intro: `Hi ${userName}, your ticket for ${event.name} is confirmed. Here are the details.`,
    details: emailDetails([
      { label: "Date", value: formatEventDate(event.starts_at) },
      { label: "Time", value: timeRange },
      { label: "Location", value: formatEventLocation(event.location_building, event.location_room) },
      // Linked to its map when that is an http(s) link. No address, no row: the
      // map link alone is not an address.
      {
        label: "Address",
        value: event.location_address?.trim() ? event.location_address : null,
        ...(mapUrl && /^https?:\/\//i.test(mapUrl) ? { href: mapUrl } : {}),
      },
      { label: "Amount paid", value: formatCents(purchase.amount_cents, { currency: purchase.currency }) },
      { label: "Order ID", value: purchase.id },
    ]),
    paragraphs: [],
  };
}

export function renderEventConfirmationEmail({
  message,
  ...input
}: Parameters<typeof eventConfirmationCopy>[0] & {
  /** The event's own message, below the details. */
  message?: EventDescription | null;
}) {
  return renderEmailCopy(eventConfirmationCopy(input), { message });
}
