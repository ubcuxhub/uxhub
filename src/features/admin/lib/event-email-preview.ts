import { applicationEmailCopy } from "@/lib/email/application-templates";
import type { EmailCopy } from "@/lib/email/email-copy";
import { refundIssuedCopy } from "@/lib/email/refund-templates";
import { eventReminderCopy } from "@/lib/email/reminder-templates";
import { eventConfirmationCopy } from "@/lib/email/templates";
import type { EventApplicationSettingsRow, EventRow } from "@/lib/supabase/models";
import type { EventEmail } from "@/lib/supabase-helpers/event-emails";
import { REMINDER_LEAD_HOURS, type EventReminderKind } from "@/lib/supabase-helpers/event-reminders";
import { formatUserName, type UserName } from "@/lib/user-name";

/** The parts of the event its emails mention, for the preview and test emails. */
export interface EventEmailContext {
  event: Pick<
    EventRow,
    | "name"
    | "starts_at"
    | "ends_at"
    | "location_type"
    | "location_building"
    | "location_room"
    | "location_address"
    | "location_address_url"
    | "regular_price"
    | "member_price"
  >;
  slug: string;
  /** The event's "Confirm by"; each real email names the applicant's own deadline. */
  confirmationDeadline: string | null;
  /** When decisions are released, if that is still ahead. */
  decisionsReleaseAt: string | null;
}

type EmailEvent = EventEmailContext["event"] & Pick<EventRow, "slug" | "configured_slug">;

export function eventEmailContext(
  event: EmailEvent,
  settings: Pick<EventApplicationSettingsRow, "confirmation_deadline" | "decisions_release_at"> | null,
  now: Date
): EventEmailContext {
  const deadline = settings?.confirmation_deadline;
  const release = settings?.decisions_release_at;
  return {
    event: {
      name: event.name.trim() || "Untitled event",
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      location_type: event.location_type,
      location_building: event.location_building,
      location_room: event.location_room,
      location_address: event.location_address,
      location_address_url: event.location_address_url,
      regular_price: event.regular_price,
      member_price: event.member_price,
    },
    slug: event.configured_slug ?? event.slug,
    confirmationDeadline: deadline ? new Date(deadline).toISOString() : null,
    decisionsReleaseAt: release && Date.parse(release) > now.getTime() ? new Date(release).toISOString() : null,
  };
}

/** A ticket's price in a made-up refund, for an event that has none any more. */
const EXAMPLE_PRICE = 10;

const HOUR = 60 * 60 * 1000;

/**
 * An email's own words as `person` would get them, from the templates that send
 * it. What only a real send knows is made up: the order, and a deadline taken
 * from the event.
 */
export function eventEmailCopy(
  email: EventEmail,
  { event, confirmationDeadline, decisionsReleaseAt }: EventEmailContext,
  person: UserName,
  hasCustomMessage: boolean,
  /** Which event reminder. */
  reminder: EventReminderKind = "1d"
): EmailCopy {
  switch (email) {
    case "registration_confirmed":
      return eventConfirmationCopy({
        event,
        purchase: { id: "Example", amount_cents: Math.round(Number(event.regular_price ?? 0) * 100), currency: "CAD" },
        userName: formatUserName(person),
      });
    case "event_reminder":
      return eventReminderCopy({
        kind: reminder,
        firstName: person.first_name,
        eventName: event.name,
        startsAt: event.starts_at,
        endsAt: event.ends_at,
        location: {
          type: event.location_type,
          restricted: false,
          building: event.location_building ?? undefined,
          room: event.location_room ?? undefined,
          address: event.location_address ?? undefined,
        },
        // As it goes out on time.
        ...(event.starts_at ? { now: new Date(Date.parse(event.starts_at) - REMINDER_LEAD_HOURS[reminder] * HOUR) } : {}),
      });
    case "refund_issued": {
      const cents = Math.round((Number(event.regular_price) || Number(event.member_price) || EXAMPLE_PRICE) * 100);
      return refundIssuedCopy({
        kind: "event_ticket",
        itemName: event.name,
        userName: formatUserName(person),
        refundCents: cents,
        paidCents: cents,
        totalRefundedCents: cents,
        currency: "CAD",
        ticketNoLongerValid: true,
        // Only whether there is one shows in the words.
        purchasesUrl: "#",
        orderId: "Example",
      });
    }
    default:
      return applicationEmailCopy({
        kind: email,
        firstName: person.first_name,
        eventName: event.name,
        offerExpiresAt: email === "accepted" || email === "offer_reminder" ? confirmationDeadline : null,
        decisionsReleaseAt: email === "received" ? decisionsReleaseAt : null,
        hasCustomMessage,
      });
  }
}
