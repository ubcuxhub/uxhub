import { expect, it } from "vitest";

import { plainDescription } from "@/lib/event-description";

import { renderApplicationEmail } from "./application-templates";
import { renderEventReminderEmail } from "./reminder-templates";
import { renderEventConfirmationEmail } from "./templates";

const eventUrl = "https://www.ubcuxhub.ca/portal/events/jam";
const event = { name: "Jam", starts_at: "2026-11-28T01:00:00Z", ends_at: null, location_building: "IKB", location_room: null, location_address: null, location_address_url: null };
const application = (kind: "received" | "offer_reminder") => (message: never) =>
  renderApplicationEmail({ kind, firstName: "Ada", eventName: "Jam", eventUrl, offerExpiresAt: null, message });

/** Each email, and the words its message goes between. */
const emails: [string, (message: never) => { html: string }, string, string][] = [
  ["received", application("received"), "received your application", "UX Hub execs will review it"],
  ["offer_reminder", application("offer_reminder"), "runs out in less than a day", "Confirm your spot in the portal"],
  ["registration_confirmed", (message) => renderEventConfirmationEmail({ event, purchase: { id: "order-1", amount_cents: 0, currency: "CAD" }, userName: "Ada", message }), "order-1", ">UBC UX Hub<"],
  ["event_reminder", (message) => renderEventReminderEmail({ kind: "1d", firstName: "Ada", eventName: "Jam", eventUrl, startsAt: event.starts_at, endsAt: null, location: { type: "in_person", restricted: false, building: "IKB" }, message }), ">IKB<", "Your ticket and its QR code"],
];

it.each(emails)("puts the message in %s between the app's own words, escaped", (_email, render, before, after) => {
  const { html } = render(plainDescription("Bring <b>snacks</b>") as never);
  const position = html.indexOf("Bring &lt;b&gt;snacks&lt;/b&gt;");
  expect(position).toBeGreaterThan(html.indexOf(before));
  expect(position).toBeLessThan(html.indexOf(after));
});

it.each(emails)("sends the standard %s when the message is blank", (_email, render) => {
  expect(render(plainDescription("  ") as never)).toEqual(render(null as never));
});
