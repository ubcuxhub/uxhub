import { describe, expect, it } from "vitest";

import { decisionRelease, describeHeldOffers, heldOffersLabel, offersStat } from "./offer-wording";

const AT = "2027-01-01T15:00:00+00:00"; // 8:00 AM Pacific, on daylight time all year
const before = new Date("2026-12-29T00:00:00Z");
const released = { released: true, releaseAt: null };
const undated = { released: false, releaseAt: null };

describe("decisionRelease", () => {
  it("follows application_decisions_released: true without a date, or once it has passed", () => {
    expect(decisionRelease(null, before)).toEqual(released);
    expect(decisionRelease(undefined, before)).toEqual(released);
    expect(decisionRelease(AT, before)).toEqual({ released: false, releaseAt: AT });
    expect(decisionRelease(AT, new Date(AT)).released).toBe(true);
  });
});

describe("offer wording", () => {
  it("says offers are out once released", () => {
    expect(offersStat(released)).toEqual({ label: "Offers out" });
    expect(offersStat(decisionRelease(AT, new Date(AT)))).toEqual({ label: "Offers out" });
    expect(heldOffersLabel(released)).toBe("Offers out");
    expect(describeHeldOffers(1, released)).toBe("1 offer out");
    expect(describeHeldOffers(42, released)).toBe("42 offers out");
  });

  it("says accepted, with the Pacific release time, before then", () => {
    const release = decisionRelease(AT, before);
    expect(offersStat(release)).toEqual({
      label: "Accepted",
      detail: "Not released yet · Jan 1, 8:00 AM",
    });
    expect(heldOffersLabel(release)).toBe("Offers not released");
    expect(describeHeldOffers(1, release)).toBe("1 accepted (not released)");
  });

  it("leaves the time out when there isn't one", () => {
    expect(offersStat(undated)).toEqual({ label: "Accepted", detail: "Not released yet" });
    expect(heldOffersLabel(undated)).toBe("Offers not released");
    expect(describeHeldOffers(42, undated)).toBe("42 accepted (not released)");
  });
});
