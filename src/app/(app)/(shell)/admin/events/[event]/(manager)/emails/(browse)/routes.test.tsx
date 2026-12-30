import type React from "react";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  client: vi.fn(),
  resolve: vi.fn(),
  event: vi.fn(),
  slug: vi.fn(),
  settings: vi.fn(),
  emailSettings: vi.fn(),
  status: vi.fn(),
  reminder: vi.fn(),
  seats: vi.fn(),
  used: vi.fn(),
  list: () => null,
  frame: () => null,
  notFound: vi.fn(() => {
    throw new Error("Not found");
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.guard }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: "service" }));
vi.mock("@/features/admin/lib/resolve-event-param", () => ({ resolveAdminEventId: mocks.resolve }));
vi.mock("@/lib/supabase-helpers/events", () => ({ fetchEventById: mocks.event, fetchEventBySlug: mocks.slug }));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({ fetchEventApplicationSettings: mocks.settings }));
vi.mock("@/lib/supabase-helpers/event-reminders", async (original) => ({ ...(await original<object>()), fetchEventReminderChoice: mocks.reminder }));
vi.mock("@/lib/supabase-helpers/event-tickets", () => ({ fetchEventSeatCounts: mocks.seats }));
vi.mock("@/lib/supabase-helpers/event-emails", async (original) => ({ ...(await original<object>()), fetchEventEmailSettings: mocks.emailSettings, fetchEventEmailStatus: mocks.status, fetchBulkEmailsUsedToday: mocks.used }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/features/admin/components/event-manager/EventEmails", () => ({ EventEmails: mocks.list }));
vi.mock("@/features/admin/components/event-manager/EventEmailsProvider", () => ({ EventEmailsProvider: () => null }));
vi.mock("@/features/admin/components/event-manager/EventEmailPanel", () => ({ EventEmailPanel: () => null }));
vi.mock("@/components/shared/RecordDrawer", () => ({ RecordFrame: mocks.frame }));

import EventEmailPage from "./[email]/page";
import EventEmailsLayout from "./layout";
import EventEmailsPage from "./page";

const ID = "123e4567-e89b-12d3-a456-426614174000";
const layout = (event = ID) => EventEmailsLayout({ children: "child", params: Promise.resolve({ event }) });
const page = (event = ID) => EventEmailsPage({ params: Promise.resolve({ event }) });
const email = (name: string, event = ID) => EventEmailPage({ params: Promise.resolve({ event, email: name }) });
const none = { sent: 0, waiting: 0, failed: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BULK_EMAIL_DAILY_CAP", "");
  mocks.guard.mockResolvedValue(undefined);
  mocks.client.mockResolvedValue({});
  mocks.resolve.mockResolvedValue(ID);
  mocks.slug.mockResolvedValue({ id: ID });
  mocks.event.mockResolvedValue({
    id: ID, name: "Event", slug: "old", configured_slug: "new", status: "draft", canceled_at: null,
    starts_at: null, ends_at: null, requires_application: false,
  });
  mocks.settings.mockResolvedValue({ confirmation_deadline: "2027-01-08T00:00:00+00:00", decision_messages: {} });
  mocks.emailSettings.mockResolvedValue(null);
  mocks.status.mockResolvedValue({ registration_confirmed: none, event_reminder: none, refund_issued: none });
  mocks.used.mockResolvedValue(3);
  mocks.reminder.mockResolvedValue({ enabled: true, times: ["1w", "2h"], since: {} });
  mocks.seats.mockResolvedValue(new Map([[ID, { tickets: 71 }]]));
});

it("authorizes every route component before any fetch", async () => {
  mocks.guard.mockRejectedValue(new Error("Denied"));
  for (const render of [layout, page, () => email("event_reminder")]) await expect(render()).rejects.toThrow("Denied");
  for (const fetch of [mocks.client, mocks.resolve, mocks.event, mocks.emailSettings, mocks.status, mocks.used, mocks.reminder, mocks.seats]) expect(fetch).not.toHaveBeenCalled();
});

it("lists the emails around the open one, reading the counts with the service role", async () => {
  const { props } = await layout() as React.ReactElement<{ eventId: string; children: React.ReactElement<Record<string, unknown>>[] }>;
  const [list, frame] = props.children;
  expect(mocks.status).toHaveBeenCalledWith("service", ID);
  expect(props.eventId).toBe(ID);
  expect(list.props).toMatchObject({ listHref: `/admin/events/${ID}/emails`, usage: expect.stringMatching(/^3 of 70 /) });
  expect((list.props.rows as { email: string }[]).map((row) => row.email)).toEqual(["registration_confirmed", "event_reminder"]);
  expect(frame.props).toMatchObject({ listHref: `/admin/events/${ID}/emails`, morph: false, children: "child" });
});

it("opens an email with what it needs", async () => {
  const { props } = await email("event_reminder");
  expect(props).toMatchObject({
    email: "event_reminder",
    title: "Event reminder",
    context: { event: { name: "Event" }, slug: "new", confirmationDeadline: "2027-01-08T00:00:00.000Z" },
    setting: { enabled: true, message: null, reminder: { times: ["1w", "2h"] } },
    capWarning: expect.stringMatching(/^This event has 71 attendees/),
    locked: false,
  });
});

it.each(["nonsense", "toString", "accepted", "refund_issued"])("is a 404 for %s, which this event doesn't send", async (name) => {
  await expect(email(name)).rejects.toThrow("Not found");
});

it("leaves a slug to the page, which redirects to the ID with its own path", async () => {
  expect(await layout("slug")).toBe("child");
  expect(mocks.status).not.toHaveBeenCalled();
  await page("slug");
  expect(mocks.resolve).toHaveBeenLastCalledWith({}, "slug", "/emails");
  await email("event_reminder", "slug");
  expect(mocks.resolve).toHaveBeenLastCalledWith({}, "slug", "/emails/event_reminder");
  mocks.slug.mockResolvedValue(null);
  await expect(layout("slug")).rejects.toThrow("Not found");
});

it("is a 404 for an event that doesn't exist", async () => {
  mocks.event.mockResolvedValue(null);
  await expect(layout()).rejects.toThrow("Not found");
  await expect(email("event_reminder")).rejects.toThrow("Not found");
});
