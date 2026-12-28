import { afterEach, describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/log", () => ({ log: { warn } }));

import { getBulkEmailDailyCap } from "./bulk-cap";

afterEach(() => {
  vi.unstubAllEnvs();
  warn.mockClear();
});

describe("getBulkEmailDailyCap", () => {
  it.each([undefined, "", "  "])("defaults to 70 when unset (%j)", (value) => {
    vi.stubEnv("BULK_EMAIL_DAILY_CAP", value);
    expect(getBulkEmailDailyCap()).toBe(70);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([["40", 40], [" 500 ", 500], ["0", 0]])("reads %j", (value, expected) => {
    vi.stubEnv("BULK_EMAIL_DAILY_CAP", value);
    expect(getBulkEmailDailyCap()).toBe(expected);
  });

  it.each(["unlimited", "Unlimited "])("has no cap for %j", (value) => {
    vi.stubEnv("BULK_EMAIL_DAILY_CAP", value);
    expect(getBulkEmailDailyCap()).toBeNull();
  });

  it.each(["-1", "7.5", "1e3", "seventy", '"100"', "none", "Infinity", "99999999999"])(
    "falls back to 70 for %j, and says so",
    (value) => {
      vi.stubEnv("BULK_EMAIL_DAILY_CAP", value);
      expect(getBulkEmailDailyCap()).toBe(70);
      expect(warn).toHaveBeenCalledWith("email.bulk_cap_invalid", { using: 70 });
    }
  );
});
