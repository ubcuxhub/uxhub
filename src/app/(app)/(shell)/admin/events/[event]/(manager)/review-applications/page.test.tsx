import { afterEach, beforeEach, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/features/admin/lib/resolve-event-param", () => ({ resolveAdminEventId: async () => "event-id" }));
vi.mock("@/lib/supabase-helpers/events", () => ({
  fetchEventById: async () => ({ id: "event-id", name: "UXathon", max_capacity: 60, registration_closes_at: null, starts_at: null, ends_at: null }),
}));
vi.mock("@/lib/supabase-helpers/application-review-notes", () => ({ fetchReviewerNoteCounts: async () => ({}) }));
vi.mock("@/lib/supabase-helpers/event-applications", () => ({ fetchEventApplicationSummaries: async () => [] }));
vi.mock("@/lib/supabase-helpers/event-tickets", () => ({ fetchEventSeatCounts: async () => new Map() }));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({ fetchEventApplicationSettings: settings }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/features/admin/components/ReviewApplicationsClient", () => ({ ReviewApplicationsClient: () => null }));

import ReviewApplicationsPage from "./page";

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-29T00:00:00Z") }));
afterEach(() => vi.useRealTimers());

it("tells the list whether decisions are released", async () => {
  const release = async () => {
    const result = await ReviewApplicationsPage({ params: Promise.resolve({ event: "event-id" }) });
    return result.props.release;
  };
  settings.mockResolvedValue({ decisions_release_at: "2026-12-31T15:00:00Z" });
  expect(await release()).toEqual({ released: false, releaseAt: "2026-12-31T15:00:00Z" });
  settings.mockResolvedValue({ decisions_release_at: "2026-12-01T16:00:00Z" });
  expect((await release()).released).toBe(true);
  settings.mockResolvedValue(null);
  expect((await release()).released).toBe(true);
});
