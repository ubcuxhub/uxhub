import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { eventSlugError } from "@/features/admin/lib/event-configuration";
import { slugify } from "@/lib/slug";
import { customEventPage, registeredEventPageSlugs } from "./registry";
import { CUSTOM_EVENT_PAGE_SLUGS, hasCustomEventPage } from "./slugs";

describe("custom event page registry", () => {
  it("keys every page by a slug the event builder would accept", () => {
    for (const slug of registeredEventPageSlugs()) {
      expect(slugify(slug), slug).toBe(slug);
      expect(eventSlugError(slug), slug).toBeNull();
    }
  });

  it("registers a loader for exactly the slugs the builder knows about", () => {
    expect([...registeredEventPageSlugs()].sort()).toEqual([...CUSTOM_EVENT_PAGE_SLUGS].sort());
  });

  it("loads a component for every registered slug", async () => {
    for (const slug of registeredEventPageSlugs()) {
      const page = await customEventPage(slug);
      expect(typeof page?.default, slug).toBe("function");
      if (page?.metadata !== undefined) expect(typeof page.metadata, slug).toBe("function");
    }
  });

  it.each([null, undefined, "", "not-a-registered-event", "constructor", "__proto__", "toString"])(
    "has no page for %j",
    async (slug) => {
      expect(await customEventPage(slug)).toBeNull();
      expect(hasCustomEventPage(slug)).toBe(false);
    },
  );
});
