/**
 * The events whose public page at `/events/<slug>` is built in code. Kept apart
 * from `registry.ts`, which loads the pages on the server, so a client
 * component (the event builder's marketing setting) can check a slug without
 * bundling a page. `registry.ts` must give each slug here a loader, and
 * `registry.test.ts` fails until both lists agree.
 */
export const CUSTOM_EVENT_PAGE_SLUGS = ["uxathon-2027"] as const satisfies readonly string[];

export type CustomEventPageSlug = (typeof CUSTOM_EVENT_PAGE_SLUGS)[number];

/** Whether `slug` is an event whose public page is built in code. */
export function hasCustomEventPage(slug: string | null | undefined): slug is CustomEventPageSlug {
  return !!slug && (CUSTOM_EVENT_PAGE_SLUGS as readonly string[]).includes(slug);
}
