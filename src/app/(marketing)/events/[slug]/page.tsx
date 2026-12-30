import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { loadCurrentUser } from "@/lib/auth/current-user";
import { hasAdminAccess } from "@/lib/auth/roles";
import { eventWorkingDocument } from "@/features/admin/lib/event-presentation";
import { FLAGS } from "@/lib/flags";
import { fetchEventParticipantContent } from "@/lib/supabase-helpers/event-agenda";
import { fetchEventBySlug } from "@/lib/supabase-helpers/events";
import { publicMarketingDestination } from "@/lib/event-marketing";
import { fetchEventSeatCounts } from "@/lib/supabase-helpers/event-tickets";
import {
  fetchEventPeopleSections,
  fetchEventSponsors,
} from "@/lib/supabase-helpers/event-people";
import { fetchMembershipTypes } from "@/lib/supabase-helpers/memberships";
import type { EventStatus } from "@/lib/supabase/models";
import { eventStateFor, loadEventStates } from "@/features/events/lib/event-states";
import { publicEventActionFor, type PublicEventAction } from "@/features/events/lib/public-event-action";
import { DefaultEventPage } from "@/features/marketing/event-pages/DefaultEventPage";
import { customEventPage } from "@/features/marketing/event-pages/registry";

/** The event, read once per request by both the metadata and the page. */
const loadEvent = cache(async (slug: string, status: EventStatus) =>
  fetchEventBySlug(await createClient(), slug, { status })
);

/** A draft preview never registers. */
const DRAFT_PREVIEW_ACTION: PublicEventAction = { kind: "disabled", label: "Registration unavailable in draft preview" };

// Viewer-specific location projections must never enter the shared page cache.
export const dynamic = "force-dynamic";

interface EventDetailPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string }>;
}

/**
 * The event's name, summary and image for the tab and link previews. Only a
 * published event with a page here gets its own; a draft preview names
 * nothing before the page checks the viewer is an admin. A hand-built page
 * (`registry.ts`) may supply its own.
 */
export async function generateMetadata({
  params,
  searchParams,
}: EventDetailPageProps): Promise<Metadata> {
  if ((await searchParams).preview === "draft") {
    return { title: "Draft preview · UBC UX Hub", robots: { index: false } };
  }
  if (!FLAGS.studentEvents) return {};
  const event = await loadEvent((await params).slug, "active");
  if (!event || publicMarketingDestination(event).kind !== "hosted") return {};

  const custom = await customEventPage(event.slug);
  if (custom?.metadata) return custom.metadata(event);

  const description = event.short_description || undefined;
  const image = event.header_image_url || event.image_url;
  return {
    title: `${event.name} · UBC UX Hub`,
    description,
    openGraph: {
      type: "website",
      title: event.name,
      description,
      siteName: "UBC UX Hub",
      images: image ? [image] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: event.name,
      description,
      images: image ? [image] : undefined,
    },
  };
}

/**
 * Every gate runs here: the feature flag, the draft-preview check and the
 * marketing mode. The body is the event's hand-built page when `registry.ts`
 * has one for its slug, otherwise `DefaultEventPage`.
 */
export default async function EventDetailPage({
  params,
  searchParams,
}: EventDetailPageProps) {
  noStore();
  const preview = (await searchParams).preview === "draft";
  if (preview) {
    const current = await loadCurrentUser();
    if (current.status !== "authenticated" || !hasAdminAccess(current.user.role_access)) notFound();
  } else if (!FLAGS.studentEvents) redirect("/#events");

  const { slug } = await params;
  const supabase = await createClient();
  const event = await loadEvent(slug, preview ? "draft" : "active");
  if (!event) notFound();
  if (!preview) {
    const destination = publicMarketingDestination(event);
    if (destination.kind === "none") notFound();
    if (destination.kind === "external") redirect(destination.url);
  }
  if (preview && (event.configured_marketing_mode === "disabled" || event.configured_marketing_mode === "external")) notFound();
  const unfinished = preview && !!eventWorkingDocument(event);
  const [seatCounts, peopleSections, sponsors, participant, current, custom, membershipTypes] = await Promise.all([
    fetchEventSeatCounts(supabase, [event.id]),
    // Admins switch these sections off per event, as on the portal event page.
    !unfinished && event.mentors_enabled ? fetchEventPeopleSections(supabase, event.id) : [],
    !unfinished && event.sponsors_enabled ? fetchEventSponsors(supabase, event.id) : [],
    fetchEventParticipantContent(supabase, event.id),
    // The viewer, for their own registration state. A preview never registers.
    preview ? null : loadCurrentUser(),
    customEventPage(event.slug),
    fetchMembershipTypes(supabase, { includeInactive: true }),
  ]);

  const now = new Date();
  // Held offers count as taken (docs/event-states.md, "Seats"). `null`: no
  // capacity, so no limit.
  const spotsLeft = seatCounts.get(event.id)?.seatsLeft ?? event.max_capacity;
  // The event's own state, as a signed-out visitor sees it, decided by the
  // portal's rules (`eventStateFor`), so the two pages always agree. The facts
  // describe the event; the button follows the viewer.
  const eventState = eventStateFor(event, { ticket: null, application: null, seatsLeft: spotsLeft }, now);
  const viewerState = current?.status === "authenticated"
    ? (await loadEventStates(supabase, current.user.id, [event], now))[event.id]
    : eventState;
  const action = preview ? DRAFT_PREVIEW_ACTION : publicEventActionFor(viewerState, event.slug ?? slug);

  const Body = custom?.default ?? DefaultEventPage;
  return (
    <Body
      event={event}
      eventState={eventState}
      action={action}
      spotsLeft={spotsLeft}
      peopleSections={peopleSections}
      sponsors={sponsors}
      participant={participant}
      membershipTypes={membershipTypes}
      preview={preview}
    />
  );
}
