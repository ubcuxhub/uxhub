import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RecordNotFound } from "@/components/shared/RecordDrawer";
import type { EventRow } from "@/lib/supabase/models";

vi.mock("server-only", () => ({}));

const EVENT_ID = "123e4567-e89b-12d3-a456-426614174000";

const calls = vi.hoisted(() => [] as string[]);
const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  fetchEventById: vi.fn(),
  fetchEventSeatCounts: vi.fn(),
  fetchEventApplicationStatusCounts: vi.fn(),
  fetchEventApplicationSettings: vi.fn(),
  fetchCheckInStatuses: vi.fn(),
  fetchEventBySlug: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@/lib/auth/guards", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase-helpers/memberships", () => ({ fetchMembershipTypes: async () => [] }));
vi.mock("@/lib/supabase-helpers/events", () => ({
  fetchEventById: mocks.fetchEventById,
  fetchEventBySlug: mocks.fetchEventBySlug,
}));
vi.mock("@/lib/supabase-helpers/event-tickets", () => ({
  fetchEventSeatCounts: mocks.fetchEventSeatCounts,
}));
vi.mock("@/lib/supabase-helpers/check-ins", () => ({
  fetchCheckInStatuses: mocks.fetchCheckInStatuses,
}));
vi.mock("@/lib/supabase-helpers/event-applications", () => ({
  fetchEventApplicationStatusCounts: mocks.fetchEventApplicationStatusCounts,
}));
vi.mock("@/lib/supabase-helpers/event-application-settings", () => ({
  fetchEventApplicationSettings: mocks.fetchEventApplicationSettings,
}));
// The client halves only need to be identifiable here.
vi.mock("@/features/admin/components/AdminEventRecord", () => ({
  AdminEventRecord: function AdminEventRecord() {
    return null;
  },
}));
vi.mock("@/components/shared/RecordDrawer", () => ({
  RecordNotFound: function RecordNotFound() {
    return null;
  },
}));

import { AdminEventRecordRoute } from "./AdminEventRecordRoute";

const counts = { submitted: 2, accepted: 1, rejected: 0, waitlisted: 0, total: 3 };

function event(overrides: Partial<EventRow> = {}) {
  return { id: EVENT_ID, max_capacity: 40, ...overrides } as EventRow;
}

async function route(eventParam: string) {
  const element = await AdminEventRecordRoute({ eventParam });
  expect(isValidElement(element)).toBe(true);
  return element as ReactElement<Record<string, unknown>> & { type: { name: string } };
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  mocks.requireAdmin.mockImplementation(async () => {
    calls.push("guard");
  });
  mocks.fetchEventById.mockImplementation(async () => {
    calls.push("fetch");
    return event();
  });
  mocks.fetchEventSeatCounts.mockResolvedValue(
    new Map([[EVENT_ID, { tickets: 12, heldOffers: 1, seatsLeft: 27 }]])
  );
  mocks.fetchEventApplicationStatusCounts.mockResolvedValue(counts);
  mocks.fetchCheckInStatuses.mockResolvedValue(
    new Map([
      ["t1_s1", "2026-11-20T02:00:00.000Z"],
      ["t1_s2", "2026-11-20T03:00:00.000Z"],
      ["t2_s1", null],
    ])
  );
  mocks.fetchEventApplicationSettings.mockResolvedValue(null);
  mocks.fetchEventBySlug.mockResolvedValue(null);
});

describe("AdminEventRecordRoute", () => {
  it("guards before fetching, then renders the record", async () => {
    const element = await route(EVENT_ID);

    expect(calls).toEqual(["guard", "fetch"]);
    expect(element.type.name).toBe("AdminEventRecord");
    expect(element.props).toMatchObject({
      event: { id: EVENT_ID },
      seats: { tickets: 12, heldOffers: 1, seatsLeft: 27 },
      checkedIn: 1,
      // No applications on an event that doesn't take them.
      applications: null,
    });
  });

  it("passes the application counts for an event that takes them", async () => {
    mocks.fetchEventById.mockResolvedValue(event({ requires_application: true }));

    expect((await route(EVENT_ID)).props.applications).toEqual(counts);
  });

  it("passes whether decisions are released", async () => {
    expect((await route(EVENT_ID)).props.release).toEqual({ released: true, releaseAt: null });
    const releaseAt = "2099-12-31T15:00:00Z";
    mocks.fetchEventApplicationSettings.mockResolvedValue({ decisions_release_at: releaseAt });
    expect((await route(EVENT_ID)).props.release).toEqual({ released: false, releaseAt });
  });

  it("stops at the guard for someone who isn't an admin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /401"));

    await expect(AdminEventRecordRoute({ eventParam: EVENT_ID })).rejects.toThrow("/401");
    expect(mocks.fetchEventById).not.toHaveBeenCalled();
    expect(mocks.fetchEventBySlug).not.toHaveBeenCalled();
  });

  it("falls back to the capacity when the seat count has no row", async () => {
    mocks.fetchEventSeatCounts.mockResolvedValue(new Map());

    const element = await route(EVENT_ID);

    expect(element.props.seats).toEqual({ tickets: 0, heldOffers: 0, seatsLeft: 40 });
  });

  it("keeps no seats left for an event without a capacity", async () => {
    mocks.fetchEventById.mockResolvedValue(event({ max_capacity: null }));
    mocks.fetchEventSeatCounts.mockResolvedValue(
      new Map([[EVENT_ID, { tickets: 12, heldOffers: 0, seatsLeft: null }]])
    );

    expect((await route(EVENT_ID)).props.seats).toEqual({ tickets: 12, heldOffers: 0, seatsLeft: null });
  });

  it("shows not found in the drawer for a missing event", async () => {
    mocks.fetchEventById.mockResolvedValue(null);

    expect((await route(EVENT_ID)).type).toBe(RecordNotFound);
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("handles an unknown slug the same way, without a uuid query", async () => {
    expect((await route("nope")).type).toBe(RecordNotFound);
    expect(mocks.fetchEventById).not.toHaveBeenCalled();
  });

  it("redirects a slug to the id", async () => {
    mocks.fetchEventBySlug.mockResolvedValue({ id: EVENT_ID });

    await expect(AdminEventRecordRoute({ eventParam: "portfolio-night" })).rejects.toThrow(
      `NEXT_REDIRECT /admin/events/${EVENT_ID}`
    );
  });
});
