import type { EventState } from "@/features/events/lib/event-states";
import type { PublicEventAction } from "@/features/events/lib/public-event-action";
import type { PricedTier } from "@/features/events/lib/tier-prices";
import type { EventRow } from "@/lib/supabase/models";
import type { EventParticipantContent } from "@/lib/supabase-helpers/event-agenda";
import type { EventPeopleSection } from "@/lib/supabase-helpers/event-people";
import type { fetchEventSponsors } from "@/lib/supabase-helpers/event-people";

/** What a custom marketing page receives. Every gate has already run in the route. */
export interface EventMarketingPageProps {
  event: EventRow;
  /** The event's own state, as a signed-out visitor sees it. */
  eventState: EventState;
  /** The viewer's button. In a draft preview it is disabled. */
  action: PublicEventAction;
  /** `null`: no capacity limit. */
  spotsLeft: number | null;
  peopleSections: EventPeopleSection[];
  sponsors: Awaited<ReturnType<typeof fetchEventSponsors>>;
  participant: EventParticipantContent;
  /** Every membership, to name the ones the event prices apart. */
  membershipTypes: PricedTier[];
  preview: boolean;
}
