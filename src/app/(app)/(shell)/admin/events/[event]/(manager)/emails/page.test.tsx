import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  client: vi.fn(),
  resolve: vi.fn(),
  event: vi.fn(),
  settings: vi.fn(),
  emailSettings: vi.fn(),
  status: vi.fn(),
  used: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("Not found");
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.guard }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: "service" }));
vi.mock("@/features/admin/lib/resolve-event-param", () => ({ resolveAdminEventId: mocks.resolve }));
vi.mock("@/lib/supabase-helpers/events", () => ({ fetchEventById: mocks.event }));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({ fetchEventApplicationSettings: mocks.settings }));
vi.mock("@/lib/supabase-helpers/event-emails", () => ({ fetchEventEmailSettings: mocks.emailSettings, fetchEventEmailStatus: mocks.status, fetchBulkEmailsUsedToday: mocks.used }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/features/admin/components/event-manager/EventEmails", () => ({ EventEmails: () => null }));

import EventEmailsPage from "./page";

const page = () => EventEmailsPage({ params: Promise.resolve({ event: "slug" }) });
const none = { sent: 0, waiting: 0, failed: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("BULK_EMAIL_DAILY_CAP", "");
  mocks.guard.mockResolvedValue(undefined);
  mocks.client.mockResolvedValue({});
  mocks.resolve.mockResolvedValue("event-id");
  mocks.event.mockResolvedValue({
    id: "event-id", name: "Event", slug: "old", configured_slug: "new", status: "draft", canceled_at: null,
    starts_at: null, ends_at: null, requires_application: false, reminder_schedule: "2h",
  });
  mocks.settings.mockResolvedValue({ confirmation_deadline: "2027-01-08T00:00:00+00:00", decision_messages: {} });
  mocks.emailSettings.mockResolvedValue(null);
  mocks.status.mockResolvedValue({ registration_confirmed: none, event_reminder: none, refund_issued: none });
  mocks.used.mockResolvedValue(3);
});

it("authorizes before any fetch, then reads the counts with the service role", async () => {
  mocks.guard.mockRejectedValueOnce(new Error("Denied"));
  await expect(page()).rejects.toThrow("Denied");
  for (const fetch of [mocks.client, mocks.emailSettings, mocks.status, mocks.used]) expect(fetch).not.toHaveBeenCalled();

  const { props } = await page();
  expect(mocks.resolve).toHaveBeenCalledWith({}, "slug", "/emails");
  expect(mocks.status).toHaveBeenCalledWith("service", "event-id");
  expect(props).toMatchObject({
    eventId: "event-id",
    context: { event: { name: "Event" }, slug: "new", confirmationDeadline: "2027-01-08T00:00:00.000Z" },
    applicationReceived: true,
    reminderSchedule: "2h",
    locked: false,
  });
  expect(props.usage).toMatch(/^3 of 70 /);
});

it("is a 404 for an event that doesn't exist", async () => {
  mocks.event.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("Not found");
});
