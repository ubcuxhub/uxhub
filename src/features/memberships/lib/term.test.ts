import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMembershipTermEndsAt = vi.hoisted(() => vi.fn());
const logMocks = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T,>(fn: T) => fn,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase-helpers/app-settings", () => ({
  fetchMembershipTermEndsAt,
}));
vi.mock("@/lib/log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/log")>()),
  log: logMocks,
}));

import {
  getMembershipTermEndsAt,
  getMembershipTermEndsAtForDisplay,
} from "./term";

const TERM_END = "2027-04-30T00:00:00.000Z";
const refused = { code: "PGRST301", message: "refused" };

describe("membership term end", () => {
  beforeEach(() => vi.resetAllMocks());

  it("retries a read that fails once", async () => {
    fetchMembershipTermEndsAt
      .mockRejectedValueOnce(refused)
      .mockResolvedValueOnce(TERM_END);

    await expect(getMembershipTermEndsAt()).resolves.toBe(TERM_END);
    expect(logMocks.warn).toHaveBeenCalledTimes(1);
  });

  // Null would mean "no term end", and memberships could sell after it closed.
  it("throws when the read keeps failing", async () => {
    fetchMembershipTermEndsAt.mockRejectedValue(refused);

    await expect(getMembershipTermEndsAt()).rejects.toBe(refused);
    expect(fetchMembershipTermEndsAt).toHaveBeenCalledTimes(2);
  });

  it("is undefined for display when the read keeps failing, and reports it", async () => {
    fetchMembershipTermEndsAt.mockRejectedValue(refused);

    await expect(getMembershipTermEndsAtForDisplay()).resolves.toBeUndefined();
    expect(logMocks.error).toHaveBeenCalledWith("membership.term_read_failed", {
      errorType: "SupabaseError",
      code: "PGRST301",
    });
  });

  it("keeps an unset term end distinct from a failed read", async () => {
    fetchMembershipTermEndsAt.mockResolvedValue(null);

    await expect(getMembershipTermEndsAtForDisplay()).resolves.toBeNull();
  });
});
