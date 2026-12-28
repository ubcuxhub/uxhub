"use client";

import { useState } from "react";

import { EventEmails } from "@/features/admin/components/event-manager/EventEmails";
import type { EventEmailsClient } from "@/features/admin/components/event-manager/event-emails-client";
import { eventEmailContext } from "@/features/admin/lib/event-email-preview";
import {
  describeBulkUsage,
  eventEmailGroups,
  eventEmailMessages,
  eventEmailsLocked,
  eventEmailsNotice,
} from "@/features/admin/lib/event-emails";
import type { EventEmailCounts, EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { ReminderSchedule } from "@/lib/supabase-helpers/event-reminders";

/**
 * The event manager's Emails tab (docs/event-emails.md): the real `EventEmails`
 * on fixture counts, with the server swapped for an in-memory fake that waits
 * 600ms per call.
 */

const RELEASE = "2026-12-28T20:00:00Z";
const NOW = new Date("2026-12-28T21:30:00Z");

const EVENT = {
  name: "UXathon 2027",
  slug: "uxathon-2027",
  configured_slug: null,
  status: "active" as "draft" | "active",
  canceled_at: null,
  starts_at: "2027-01-15T17:00:00Z",
  ends_at: "2027-01-17T01:00:00Z",
  requires_application: true,
  reminder_schedule: "1d",
  regular_price: 15,
  member_price: 10,
  configured_price: 15,
  location_type: "in_person" as const,
  location_building: "Life Building",
  location_room: "2201",
  location_address: "6138 Student Union Blvd, Vancouver",
  location_address_url: null,
};

const counts = (sent = 0, waiting = 0, failed = 0): EventEmailCounts => ({ sent, waiting, failed });

const NONE: EventEmailStatus = {
  received: counts(),
  accepted: counts(),
  waitlisted: counts(),
  rejected: counts(),
  offer_reminder: counts(),
  registration_confirmed: counts(),
  event_reminder: counts(),
  refund_issued: counts(),
};

const MID_RELEASE: EventEmailStatus = {
  ...NONE,
  received: counts(107),
  accepted: counts(40),
  waitlisted: counts(20),
  rejected: counts(10, 37),
};

interface EmailsScenario {
  event?: Partial<typeof EVENT>;
  status: EventEmailStatus;
  used: number;
  cap: number | null;
  receivedOff?: boolean;
}

export const EMAILS_SCENARIOS: Record<string, EmailsScenario> = {
  emails: { status: MID_RELEASE, used: 70, cap: 70 },
  "emails-failed": {
    status: {
      ...MID_RELEASE,
      rejected: counts(47),
      registration_confirmed: counts(45, 0, 1),
      refund_issued: counts(2),
    },
    used: 12,
    cap: 70,
  },
  "emails-draft": { event: { status: "draft" }, receivedOff: true, status: NONE, used: 0, cap: 70 },
  "emails-no-applications": {
    event: { requires_application: false, regular_price: 0, member_price: 0, configured_price: 0 },
    status: { ...NONE, registration_confirmed: counts(84) },
    used: 6,
    cap: 70,
  },
  "emails-unlimited": { status: { ...MID_RELEASE, rejected: counts(47) }, used: 1240, cap: null },
};

const wait = () => new Promise((resolve) => setTimeout(resolve, 600));

export function EmailsTemplate({ scenario }: { scenario: EmailsScenario }) {
  const [stored, setStored] = useState<Record<string, unknown>>({
    accepted: [{ type: "paragraph", spans: [{ text: "Bring a laptop and a charger. Lunch is on us." }] }],
    event_reminder: [{ type: "paragraph", spans: [{ text: "Doors open at 8:30. Bring your student card." }] }],
  });
  const [schedule, setSchedule] = useState<ReminderSchedule>("1d");
  const [received, setReceived] = useState(!scenario.receivedOff);
  const event = { ...EVENT, ...scenario.event, reminder_schedule: schedule };

  const client: EventEmailsClient = {
    saveMessage: async ({ email, message }) => {
      await wait();
      setStored((current) => ({ ...current, [email]: message }));
      return { ok: true };
    },
    saveReminder: async ({ schedule: next }) => {
      await wait();
      setSchedule(next);
      return { ok: true };
    },
    saveReceived: async ({ enabled }) => {
      await wait();
      setReceived(enabled);
      return { ok: true };
    },
    sendTest: async () => {
      await wait();
      return { ok: true, sentTo: "exec@example.test" };
    },
  };

  return (
    <EventEmails
      eventId="fixture-event"
      context={eventEmailContext(event, { confirmation_deadline: "2027-01-08T07:59:00Z", decisions_release_at: RELEASE }, NOW)}
      groups={eventEmailGroups({ event, decisionsReleaseAt: RELEASE, applicationReceived: received, status: scenario.status, studentEvents: true, now: NOW })}
      messages={eventEmailMessages(stored, stored)}
      reminderSchedule={schedule}
      applicationReceived={received}
      notice={eventEmailsNotice(event, true, NOW)}
      usage={describeBulkUsage(scenario.used, scenario.cap, NOW)}
      locked={eventEmailsLocked(event, NOW)}
      client={client}
    />
  );
}
