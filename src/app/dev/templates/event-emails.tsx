"use client";

import { useState, type MouseEvent } from "react";

import { RecordFrame } from "@/components/shared/RecordDrawer";
import { EventEmailPanel } from "@/features/admin/components/event-manager/EventEmailPanel";
import { EventEmails } from "@/features/admin/components/event-manager/EventEmails";
import { EventEmailsProvider } from "@/features/admin/components/event-manager/EventEmailsProvider";
import type { EventEmailsClient } from "@/features/admin/components/event-manager/event-emails-client";
import { eventEmailContext } from "@/features/admin/lib/event-email-preview";
import {
  describeBulkUsage,
  eventEmailRows,
  eventEmailSettings,
  eventEmailsLocked,
  eventEmailsNotice,
  reminderCapWarning,
} from "@/features/admin/lib/event-emails";
import type { Json } from "@/lib/supabase/database.types";
import type { EventEmail, EventEmailCounts, EventEmailStatus } from "@/lib/supabase-helpers/event-emails";
import type { EventReminderChoice } from "@/lib/supabase-helpers/event-reminders";

/**
 * The event manager's Emails tab (docs/event-emails.md): the real `EventEmails`
 * on fixture counts, with the server swapped for an in-memory fake that waits
 * 600ms per call.
 */

const LIST = "/dev/templates/emails";
const RELEASE = "2026-12-28T20:00:00Z";
const NOW = new Date("2026-12-28T21:30:00Z");

const EVENT = {
  name: "UXathon 2027",
  slug: "uxathon-2027",
  configured_slug: null,
  status: "active" as "draft" | "active",
  canceled_at: null as string | null,
  starts_at: "2027-01-15T17:00:00Z",
  ends_at: "2027-01-17T01:00:00Z",
  requires_application: true,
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
  /** The emails that start switched off. */
  off?: string[];
  reminder?: Partial<EventReminderChoice>;
  attendees?: number;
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
  "emails-draft": { event: { status: "draft" }, off: ["received", "waitlisted"], reminder: { enabled: false }, status: NONE, used: 0, cap: 70 },
  "emails-canceled": { event: { canceled_at: "2026-12-27T18:00:00Z" }, status: { ...MID_RELEASE, rejected: counts(47), refund_issued: counts(12, 3) }, used: 12, cap: 70 },
  "emails-no-applications": {
    event: { requires_application: false, regular_price: 0, member_price: 0, configured_price: 0 },
    status: { ...NONE, registration_confirmed: counts(84) },
    used: 6,
    cap: 70,
  },
  // Starts soon, so the week-before reminder has already passed.
  "emails-reminders": {
    event: { starts_at: "2027-01-03T17:00:00Z", ends_at: "2027-01-04T01:00:00Z" },
    status: { ...MID_RELEASE, rejected: counts(47) },
    used: 12,
    cap: 70,
    reminder: { times: ["1w", "3d", "1d"], since: { "1w": "2026-12-28T20:00:00Z" } },
    attendees: 120,
  },
  "emails-unlimited": { status: { ...MID_RELEASE, rejected: counts(47) }, used: 1240, cap: null },
};

const wait = () => new Promise((resolve) => setTimeout(resolve, 600));

export function EmailsTemplate({ scenario }: { scenario: EmailsScenario }) {
  const [stored, setStored] = useState<Record<string, unknown>>({
    accepted: [{ type: "paragraph", spans: [{ text: "Bring a laptop and a charger. Lunch is on us." }] }],
    event_reminder: [{ type: "paragraph", spans: [{ text: "Doors open at 8:30. Bring your student card." }] }],
  });
  const [off, setOff] = useState(scenario.off ?? []);
  const [reminder, setReminder] = useState<EventReminderChoice>({ enabled: true, times: ["1d"], since: {}, ...scenario.reminder });
  const [open, setOpen] = useState(false);
  const event = { ...EVENT, ...scenario.event };

  const client: EventEmailsClient = {
    save: async ({ email, enabled, times, message }) => {
      await wait();
      setStored((current) => ({ ...current, [email]: message }));
      if (email === "event_reminder") {
        setReminder((current) => ({ enabled, times: times?.length ? times : current.times, since: {} }));
      } else {
        setOff((current) => [...current.filter((other) => other !== email), ...(enabled ? [] : [email])]);
      }
      return { ok: true };
    },
    sendTest: async () => {
      await wait();
      return { ok: true, sentTo: "exec@example.test" };
    },
  };

  const settings = eventEmailSettings(stored, { messages: stored as NonNullable<Json>, switched_off: off }, reminder);
  const rows = eventEmailRows({ event, decisionsReleaseAt: RELEASE, settings, status: scenario.status, studentEvents: true, now: NOW });
  // Keeps the last email while the panel slides out.
  const [shown, setShown] = useState<EventEmail>("registration_confirmed");
  const row = rows.find(({ email }) => email === shown);

  // The rows are links to routes that don't exist here, so open the email in place.
  const openRow = (click: MouseEvent) => {
    const href = (click.target as Element).closest("[data-table-row-opener]")?.getAttribute("href");
    if (!href) return;
    click.preventDefault();
    setShown(href.slice(LIST.length + 1) as EventEmail);
    setOpen(true);
  };

  return (
    <EventEmailsProvider eventId="fixture-event" client={client}>
      <div onClickCapture={openRow}>
        <EventEmails
          listHref={LIST}
          currentPath={open ? `${LIST}/${shown}` : LIST}
          rows={rows}
          settings={settings}
          notice={eventEmailsNotice(event, true, NOW)}
          usage={describeBulkUsage(scenario.used, scenario.cap, NOW)}
        />
      </div>
      <RecordFrame listHref={LIST} open={open} onClose={() => setOpen(false)} morph={false}>
        {row ? (
          <EventEmailPanel
            key={shown}
            context={eventEmailContext(event, { confirmation_deadline: "2027-01-08T07:59:00Z", decisions_release_at: RELEASE }, NOW)}
            email={shown}
            title={row.name}
            setting={settings[shown]}
            capWarning={shown === "event_reminder" ? reminderCapWarning(scenario.attendees ?? 45, scenario.cap) : null}
            now={NOW.getTime()}
            locked={eventEmailsLocked(event, NOW)}
          />
        ) : null}
      </RecordFrame>
    </EventEmailsProvider>
  );
}
