import { describe, expect, it } from "vitest";

import {
  eventReminderCopy,
  formatReminderWhen,
  formatReminderWhere,
  renderEventReminderEmail,
  type EventReminderEmailInput,
} from "./reminder-templates";

const base: EventReminderEmailInput = {
  // Noon Pacific the day before.
  now: new Date("2026-11-26T19:00:00Z"),
  kind: "1d",
  firstName: "Priya",
  eventName: "Design Jam",
  eventUrl: "https://www.ubcuxhub.ca/portal/events/design-jam",
  // 6:00 PM to 9:00 PM Pacific (permanent UTC-7) on Friday, November 27, 2026.
  startsAt: "2026-11-28T01:00:00Z",
  endsAt: "2026-11-28T04:00:00Z",
  location: { type: "in_person", restricted: false, building: "Orchard Commons", room: "1001", address: "6363 Agronomy Rd" },
};

const buttons = (html: string) => html.match(/<a href=/g)?.length ?? 0;

describe("formatReminderWhen", () => {
  it("names the Pacific day and time range", () => {
    expect(formatReminderWhen(base.startsAt, base.endsAt)).toBe("Fri, Nov 27, 6:00 PM–9:00 PM Pacific time");
  });

  it("shows only the first day of a multi-day event", () => {
    expect(formatReminderWhen(base.startsAt, "2026-11-30T01:00:00Z")).toBe("Fri, Nov 27, 6:00 PM Pacific time");
  });
});

describe("formatReminderWhere", () => {
  it("joins the building and room like the receipt, with the address apart", () => {
    expect(formatReminderWhere(base.location)).toEqual({ where: "Orchard Commons 1001", address: "6363 Agronomy Rd" });
  });

  it("says online for an online event, and both for a hybrid one", () => {
    expect(formatReminderWhere({ type: "online", restricted: false, meeting_url: "https://meet.example.test" }))
      .toEqual({ where: "Online", address: null });
    expect(formatReminderWhere({ type: "hybrid", restricted: false, building: "IKB" }))
      .toEqual({ where: "IKB, or online", address: null });
  });

  it("leaves the location out when there is none", () => {
    expect(formatReminderWhere(null)).toEqual({ where: null, address: null });
    expect(formatReminderWhere({ type: "in_person", restricted: false })).toEqual({ where: null, address: null });
  });
});

describe("renderEventReminderEmail", () => {
  it("reminds a day before with the details and one ticket button", () => {
    const { subject, html } = renderEventReminderEmail(base);
    expect(subject).toBe("See you tomorrow at Design Jam");
    expect(html).toContain(">See you tomorrow at Design Jam</h1>");
    expect(html).toContain("Hi Priya, a quick reminder that Design Jam is tomorrow.");
    expect(html).toContain("Fri, Nov 27, 6:00 PM–9:00 PM Pacific time");
    expect(html).toContain("Orchard Commons 1001");
    expect(html).toContain("6363 Agronomy Rd");
    expect(html).toContain("UX Hub exec");
    expect(html).not.toMatch(/staff/i);
    expect(html).toContain(`<a href="${base.eventUrl}"`);
    expect(html).toContain(">View your ticket</a>");
    expect(buttons(html)).toBe(1);
  });

  it("says today once a held-back reminder goes out after midnight Pacific", () => {
    const lastMinuteOfTomorrow = renderEventReminderEmail({ ...base, now: new Date("2026-11-27T06:59:59Z") });
    expect(lastMinuteOfTomorrow.subject).toBe("See you tomorrow at Design Jam");

    // The end of the window for a 6:00 PM event: 6:00 AM the same day.
    for (const now of ["2026-11-27T07:00:00Z", "2026-11-27T12:59:59Z"]) {
      const { subject, html } = renderEventReminderEmail({ ...base, now: new Date(now) });
      expect(subject).toBe("See you today at Design Jam");
      expect(html).toContain("a quick reminder that Design Jam is today.");
      expect(html).not.toContain("tomorrow");
    }
  });

  it.each([
    // On time, and at the end of each window.
    ["1w", "2026-11-21T01:00:00Z"],
    ["1w", "2026-11-23T00:59:59Z"],
    ["3d", "2026-11-25T01:00:00Z"],
    ["3d", "2026-11-26T12:59:59Z"],
  ] as const)("names the date in the %s reminder sent at %s", (kind, now) => {
    const { subject, html } = renderEventReminderEmail({ ...base, kind, now: new Date(now) });
    expect(subject).toBe(kind === "1w" ? "Coming up on Friday, November 27: Design Jam" : "See you on Friday, November 27 at Design Jam");
    expect(html).toContain(
      kind === "1w"
        ? "Hi Priya, Design Jam is coming up on Friday, November 27. Here are the details."
        : "Hi Priya, a quick reminder that Design Jam is on Friday, November 27. Here are the details."
    );
    expect(html).not.toMatch(/tomorrow|today|week|days/);
  });

  it("previews an event with no start time yet", () => {
    const copy = (kind: "1w" | "3d") => eventReminderCopy({ ...base, kind, startsAt: null });
    expect(copy("1w").subject).toBe("Coming up: Design Jam");
    expect(copy("3d").intro).toBe("Hi Priya, a quick reminder that Design Jam is coming up. Here are the details.");
  });

  it("says the event starts soon two hours before", () => {
    const sentAt = (now: string) => renderEventReminderEmail({ ...base, kind: "2h", now: new Date(now) });
    const { subject, html } = sentAt("2026-11-27T23:00:00Z");
    expect(subject).toBe("Design Jam starts soon");
    expect(html).toContain("Hi Priya, Design Jam starts in about two hours.");
    expect(buttons(html)).toBe(1);
    // Held back until 20 minutes before.
    expect(sentAt("2026-11-28T00:40:00Z").html).toContain("Hi Priya, Design Jam starts soon.");
  });

  it("greets without a name and skips missing details", () => {
    const { html } = renderEventReminderEmail({ ...base, firstName: " ", location: null });
    expect(html).toContain("Hi there,");
    expect(html).not.toContain(">Where<");
    expect(html).not.toContain(">Address<");
  });

  it("escapes the event name, the location and the URL", () => {
    const { html } = renderEventReminderEmail({
      ...base,
      eventName: "<b>Jam</b>",
      eventUrl: "https://www.ubcuxhub.ca/portal/events/a%22b?x=1&y=2",
      location: { type: "in_person", restricted: false, building: "<script>", room: "" },
    });
    expect(html).not.toContain("<b>Jam</b>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;b&gt;Jam&lt;/b&gt;");
    expect(html).toContain('href="https://www.ubcuxhub.ca/portal/events/a%22b?x=1&amp;y=2"');
  });
});
