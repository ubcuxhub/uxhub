import type { Metadata } from "next";

import { readQuery } from "@/app/dev/_shell/params";
import type { EventState } from "@/features/events/lib/event-states";
import { publicEventActionFor, type PublicEventAction } from "@/features/events/lib/public-event-action";
import UxathonEventPage from "@/features/marketing/event-pages/uxathon-2027";
import type { EventMarketingPageProps } from "@/features/marketing/event-pages/types";
import { datetimeLocalToTimestamptz } from "@/lib/date";
import type { EventRow } from "@/lib/supabase/models";

import "./preview.css";

export const metadata: Metadata = { title: "UXathon 2027 page · UX Hub components" };

const CLOSES = datetimeLocalToTimestamptz("2026-12-26T23:59")!;

/** The UXathon 2027 event as the route would load it. Fixture data: no database, no session. */
const EVENT: EventRow = {
  working_document: null,
  working_revision: 0,
  legacy_draft_ids: [],
  canceled_at: null,
  cancellation_note: null,
  configured_marketing_mode: null,
  configured_marketing_url: null,
  configured_price: null,
  configured_pricing_mode: null,
  configured_slug: null,
  configured_slug_edited: true,
  revision: 0,
  pricing_policy: "legacy",
  first_published_at: null,
  agenda: null,
  agenda_enabled: false,
  created_at: "2026-10-01T00:00:00Z",
  description_rich: null,
  description: null,
  description_images: null,
  starts_at: datetimeLocalToTimestamptz("2027-01-09T09:00"),
  ends_at: datetimeLocalToTimestamptz("2027-01-10T17:00"),
  event_colour: null,
  event_type: "flagship",
  header_colour: null,
  header_image_url: null,
  id: "00000000-0000-0000-0000-000000002027",
  image_url: null,
  is_featured: true,
  location_address: null,
  location_address_url: null,
  location_building: null,
  location_room: null,
  location_type: "in_person",
  marketing_url: null,
  max_capacity: null,
  reminder_schedule: "off",
  max_team_size: null,
  member_price: 0,
  min_team_size: null,
  mentors_enabled: false,
  name: "UXathon 2027",
  publish_at: null,
  registration_closes_at: CLOSES,
  registration_opens_at: datetimeLocalToTimestamptz("2026-11-15T09:00"),
  regular_price: 0,
  tier_prices: {},
  requires_application: true,
  short_description: "UBC UX Hub's 24-hour design competition.",
  slug: "uxathon-2027",
  sponsors_enabled: false,
  status: "active",
  team_deadline: null,
  teams_enabled: false,
  updated_at: "2026-10-01T00:00:00Z",
};

const OPEN: EventState = { kind: "app-open", closesAt: CLOSES };
const action = (state: EventState) => publicEventActionFor(state, "uxathon-2027");

/**
 * `?state=`: the event's own state and the viewer's button, as the route would pass them.
 * `draft` and `submitted` are a signed-in student's button; the event itself is still open.
 */
const STATES: Record<string, { eventState: EventState; action: PublicEventAction; preview?: boolean }> = {
  open: { eventState: OPEN, action: action(OPEN) },
  draft: { eventState: OPEN, action: action({ kind: "app-draft", closesAt: CLOSES }) },
  submitted: { eventState: OPEN, action: action({ kind: "app-in-review" }) },
  closed: {
    eventState: { kind: "app-missed", closedAt: CLOSES },
    action: action({ kind: "app-missed", closedAt: CLOSES }),
  },
  // The route's draft preview: the event is a draft and the button is disabled.
  preview: {
    eventState: OPEN,
    action: { kind: "disabled", label: "Registration unavailable in draft preview" },
    preview: true,
  },
};

/**
 * `/dev/event-pages/uxathon-2027`: the UXathon 2027 page (`src/features/marketing/event-pages/
 * uxathon-2027`) on fixture props, through the same module the registry loads. `?state=open|draft|
 * submitted|closed|preview` switches the state and the button. It takes the whole window, as on
 * `/events/uxathon-2027` (`preview.css`); the loader plays on every visit.
 */
export default async function UxathonPagePreview({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const requested = readQuery(await searchParams, "state") ?? "open";
  const { eventState, action, preview = false } = STATES[requested] ?? STATES.open;
  const props: EventMarketingPageProps = {
    event: preview ? { ...EVENT, status: "draft" } : EVENT,
    eventState,
    action,
    spotsLeft: null,
    peopleSections: [],
    sponsors: [],
    participant: { location: null, agenda: [] },
    membershipTypes: [],
    preview,
  };
  return (
    <div className="uxathon-2027-preview">
      <UxathonEventPage {...props} />
    </div>
  );
}
