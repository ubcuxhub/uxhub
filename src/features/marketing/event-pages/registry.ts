import "server-only";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { EventRow } from "@/lib/supabase/models";
import type { CustomEventPageSlug } from "./slugs";
import type { EventMarketingPageProps } from "./types";

/** A hand-built marketing page: the body of `/events/<slug>` below every gate. */
export interface EventMarketingPageModule {
  default: (props: EventMarketingPageProps) => ReactNode | Promise<ReactNode>;
  /** The tab title and link previews for the published event. Without it, the standard page's. */
  metadata?: (event: EventRow) => Metadata;
}

type EventMarketingPageLoader = () => Promise<EventMarketingPageModule>;

/**
 * Hand-built marketing pages, by event slug. The route at
 * `src/app/(marketing)/events/[slug]/page.tsx` still runs every gate (the
 * feature flag, the draft-preview check, the marketing mode), so a page only
 * replaces the body. Every other event gets `DefaultEventPage`.
 *
 * To add a page:
 * 1. Build it in `./<slug>/index.tsx`: default-export a component that takes
 *    `EventMarketingPageProps`, and optionally export `metadata(event)`.
 * 2. Add the slug to `CUSTOM_EVENT_PAGE_SLUGS` in `./slugs.ts`.
 * 3. Add `"<slug>": () => import("./<slug>"),` below.
 *
 * The page follows the slug, so renaming the event's slug in the builder
 * switches it back to the standard page.
 */
const pages: Record<CustomEventPageSlug, EventMarketingPageLoader> = {
  "uxathon-2027": () => import("./uxathon-2027"),
};

const loaders: Readonly<Record<string, EventMarketingPageLoader>> = pages;

/** The hand-built page registered for `slug`, loaded. `null`: the standard page. */
export async function customEventPage(slug: string | null | undefined): Promise<EventMarketingPageModule | null> {
  if (!slug || !Object.hasOwn(loaders, slug)) return null;
  return loaders[slug]();
}

/** The registered slugs, for the registry's own tests. */
export const registeredEventPageSlugs = (): string[] => Object.keys(loaders);
