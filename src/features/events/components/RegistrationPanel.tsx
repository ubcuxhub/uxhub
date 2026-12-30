import Link from "next/link";

import { FlowLink } from "@/components/shared/FlowLink";
import { Ticket } from "@/components/shared/Ticket";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import type { EventState } from "@/features/events/lib/event-states";
import { eventEndsAt, eventPriceFor } from "@/features/events/lib/event-rules";
import {
  getPanelSpec,
  type ActionLayoutProps,
  type AlertLayoutProps,
  type PanelAction,
  type PanelContext,
  type TicketLayoutProps,
} from "@/features/events/lib/registration-panel";
import { parseTierPrices } from "@/features/events/lib/tier-prices";
import { formatMembershipTypeName } from "@/features/memberships/lib/display";
import { getMembershipTermEndsAt } from "@/features/memberships/lib/term";
import { hasApplicationAnswer } from "@/lib/application-response";
import { formatEventDateLabel, pacificDate } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import type { EventLinkRow, EventRow, EventTicketRow, PurchaseRow, UserInfoRow } from "@/lib/supabase/models";
import {
  fetchActiveApplicationQuestions,
  fetchApplicationResponses,
  fetchUserEventApplication,
} from "@/lib/supabase-helpers/event-applications";
import { fetchMembershipTypeById } from "@/lib/supabase-helpers/memberships";
import { fetchPurchaseById } from "@/lib/supabase-helpers/purchases";
import type { DbClient } from "@/lib/supabase-helpers/types";
import { cn } from "@/lib/utils";

import { QrCode } from "./QrCode";
import { TicketDialog } from "./TicketDialog";

type PanelEvent = Pick<
  EventRow,
  | "id"
  | "name"
  | "slug"
  | "starts_at"
  | "ends_at"
  | "event_colour"
  | "image_url"
  | "member_price"
  | "regular_price"
  | "pricing_policy"
  | "tier_prices"
>;

interface RegistrationPanelProps {
  event: PanelEvent & { slug: string };
  user: UserInfoRow;
  state: EventState;
  /** Buttons that can't work here, and why (`draftRegistrationBlocks`). */
  unavailable?: PanelContext["unavailable"];
  /**
   * The event's links the viewer may see (`fetchEventLinks`), which the page
   * already read; only a ticket holder's participant packages are shown.
   */
  links: EventLinkRow[];
  /** The student's ticket, which the page already read; `null` without one. */
  ticket: EventTicketRow | null;
}

/** What the ticket layout draws, beyond its copy. */
interface TicketView {
  eventName: string;
  holderName: string;
  eventColour: string | null;
  imageUrl: string | null;
  /** The ticket's `qr_token`; `null` when the ticket wasn't found, and then it shows none. */
  qrToken: string | null;
  dateLabel: string | null;
}

/**
 * The Registration card on the portal event page: one of three layouts (an
 * alert, an action, or the ticket) chosen and worded by `getPanelSpec` from
 * the student's event state. A server component, so it draws the ticket's
 * check-in code itself. The page passes the ticket and links it already read;
 * the panel fetches only a draft's progress and the club term.
 */
export async function RegistrationPanel({ event, user, state, unavailable, links: eventLinks, ticket: ticketRow }: RegistrationPanelProps) {
  const supabase = await createClient();
  const holdsTicket = state.kind === "reg-going" || state.kind === "reg-checked-in";
  const links = holdsTicket ? eventLinks : [];

  const [draftProgress, membershipTermEndsAt] = await Promise.all([
    state.kind === "app-draft" ? loadDraftProgress(supabase, event.id, user.id) : null,
    event.pricing_policy === "figma" ? getMembershipTermEndsAt() : null,
  ]);
  // A canceled event's panel says whether their payment came back.
  const refund = state.kind === "canceled" && ticketRow?.purchase_id
    ? refundStatus(await fetchPurchaseById(supabase, ticketRow.purchase_id))
    : null;

  // The checkout's rule too (EventCheckout), so the two never disagree.
  const { amount, isMember } = eventPriceFor(event, user, membershipTermEndsAt);
  if (amount === null) return <Alert>Registration is unavailable until event pricing is configured.</Alert>;
  // Named only where memberships are priced apart, and only where it shows.
  const tier = state.kind === "app-accepted" && isMember && Object.keys(parseTierPrices(event.tier_prices)).length > 0
    ? await fetchMembershipTypeById(supabase, user.membership_type_id!)
    : null;
  const context: PanelContext = {
    eventName: event.name,
    eventSlug: event.slug,
    endsAt: eventEndsAt(event),
    price: { amount, isMember, tierName: tier && formatMembershipTypeName(tier.name) },
    participantPackageUrl: links.find((link) => link.type === "participant_package")?.url ?? null,
    draftProgress,
    refund,
    unavailable,
  };
  const spec = getPanelSpec(state, context);

  return (
    <Card className="@container gap-0 py-0">
      <CardHeader className="gap-0.5 border-b px-5 pt-5 [.border-b]:pb-4">
        <CardTitle>{spec.title}</CardTitle>
        {spec.subheading ? <CardDescription>{spec.subheading}</CardDescription> : null}
      </CardHeader>
      <CardContent className="p-5">
        {spec.layout === "alert" ? (
          <AlertLayout {...spec.props} />
        ) : spec.layout === "action" ? (
          <ActionLayout {...spec.props} />
        ) : (
          <TicketLayout
            {...spec.props}
            packageActions={links.filter((link) => link.type === "participant_package").map((link) => ({
              kind: "external",
              label: !link.label || link.label === "Participant package" ? "View participant package" : link.label,
              href: link.url,
            }))}
            ticket={{
              eventName: event.name,
              holderName: holderName(user),
              eventColour: event.event_colour,
              imageUrl: event.image_url,
              qrToken: ticketRow?.qr_token ?? null,
              dateLabel: ticketDateLabel(event.starts_at, event.ends_at),
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function AlertLayout({ variant, icon: Icon, title, description, link }: AlertLayoutProps) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant={variant} icon={Icon ? <Icon /> : undefined} className="w-full gap-4 rounded-lg">
        <AlertTitle className="text-body">{title}</AlertTitle>
        <AlertDescription className="text-small">{description}</AlertDescription>
      </Alert>
      {link ? <PanelButton action={link} variant="link" size="sm" /> : null}
    </div>
  );
}

function ActionLayout({ title, description, action }: ActionLayoutProps) {
  return (
    <div className="flex flex-col gap-4 @xl:flex-row @xl:items-center @xl:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-body font-medium">{title}</p>
        {description ? <p className="text-small text-muted-foreground">{description}</p> : null}
        {action?.disabledReason ? <p className="text-small text-muted-foreground">{action.disabledReason}</p> : null}
      </div>
      {action ? <PanelButton action={action} className="@max-xl:w-full" /> : null}
    </div>
  );
}

/**
 * Wide (from an 896px card): the copy and buttons on the left, up to 480px,
 * and the 444px ticket 40px to their right; spare width stays on the far
 * right. The buttons sit in a row that wraps when the column is narrow.
 * Narrower: the copy, then the ticket, then the buttons at full width
 * (Figma "RegistrationTicket").
 */
function TicketLayout({
  badge,
  title,
  description,
  priceLine,
  ticketState,
  ticketNote,
  primary,
  secondary,
  ticket,
  packageActions,
}: TicketLayoutProps & { ticket: TicketView; packageActions: PanelAction[] }) {
  const secondaryActions = packageActions.length ? packageActions : secondary ? [secondary] : [];
  const hasActions = Boolean(primary || secondaryActions.length);

  return (
    <div className="grid gap-4 @4xl:grid-cols-[minmax(0,480px)_444px] @4xl:items-center @4xl:gap-x-10">
      <div className={cn("flex min-w-0 flex-col gap-1 text-body", hasActions && "@4xl:self-end")}>
        {badge ? <StatusBadge {...badge} className="mb-2 self-start" /> : null}
        {title ? <p className="text-foreground">{title}</p> : null}
        <p className={title ? "text-muted-foreground" : "text-foreground"}>{description}</p>
        {priceLine ? <p className="mt-2 text-small text-muted-foreground">{priceLine}</p> : null}
        {primary?.disabledReason ? <p className="text-small text-muted-foreground">{primary.disabledReason}</p> : null}
      </div>

      <div className="flex flex-col gap-2 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
        <Ticket
          eventName={ticket.eventName}
          holderName={ticket.holderName}
          eventColour={ticket.eventColour ?? undefined}
          state={ticketState}
          code={ticket.qrToken ? <QrCode token={ticket.qrToken} className="size-full" /> : null}
        />
        {ticketNote ? <p className="text-small text-muted-foreground">{ticketNote}</p> : null}
      </div>

      {hasActions ? (
        <div className="flex flex-col gap-3 @4xl:flex-row @4xl:flex-wrap @4xl:self-start">
          {primary ? <PanelButton action={primary} ticket={ticket} /> : null}
          {secondaryActions.map((action, index) => <PanelButton key={index} action={action} variant="secondary" ticket={ticket} />)}
        </div>
      ) : null}
    </div>
  );
}

function PanelButton({
  action,
  variant = "primary",
  size,
  className,
  ticket,
}: {
  action: PanelAction;
  variant?: "primary" | "secondary" | "link";
  size?: "sm";
  className?: string;
  ticket?: TicketView;
}) {
  const props = { variant, size, className } as const;
  if (action.disabledReason) return <Button {...props} disabled>{action.label}</Button>;

  switch (action.kind) {
    case "flow":
      return (
        <Button asChild {...props}>
          <FlowLink href={action.href}>{action.label}</FlowLink>
        </Button>
      );
    case "link":
      return (
        <Button asChild {...props}>
          <Link href={action.href}>{action.label}</Link>
        </Button>
      );
    case "external":
      return (
        <Button asChild {...props}>
          <a href={action.href} target="_blank" rel="noopener noreferrer">
            {action.label}
          </a>
        </Button>
      );
    case "view-ticket": {
      const button = <Button {...props}>{action.label}</Button>;
      // Without a code there's nothing to show.
      if (!ticket?.qrToken) return <Button {...props} disabled>{action.label}</Button>;
      return (
        <TicketDialog
          trigger={button}
          eventName={ticket.eventName}
          holderName={ticket.holderName}
          eventColour={ticket.eventColour}
          imageUrl={ticket.imageUrl}
          qrToken={ticket.qrToken}
          dateLabel={ticket.dateLabel}
        />
      );
    }
  }
}

/** Whether a paid purchase came back in full; `null` for a free one or none. */
function refundStatus(
  purchase: Pick<PurchaseRow, "amount_cents" | "refunded_cents"> | null
): PanelContext["refund"] {
  if (!purchase || purchase.amount_cents <= 0) return null;
  return purchase.refunded_cents >= purchase.amount_cents ? "refunded" : "not-refunded";
}

function holderName(user: Pick<UserInfoRow, "first_name" | "last_name" | "email">): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").trim() || (user.email ?? "");
}

/** "Nov 14–28, 2026" in Pacific time; the label already names both years across one. */
function ticketDateLabel(start: string | null, end: string | null): string | null {
  const label = formatEventDateLabel(start, end);
  if (!label || !start) return label;
  return /\d{4}/.test(label) ? label : `${label}, ${pacificDate(start).slice(0, 4)}`;
}

/** How many of the event's questions a draft has answered, as submit counts them. */
async function loadDraftProgress(
  supabase: DbClient,
  eventId: string,
  userId: string
): Promise<PanelContext["draftProgress"]> {
  const [questions, application] = await Promise.all([
    fetchActiveApplicationQuestions(supabase, eventId),
    fetchUserEventApplication(supabase, eventId, userId),
  ]);
  if (!application) return null;

  const responses = await fetchApplicationResponses(supabase, application.id);
  const answers = new Map(
    responses.map((response) => [response.event_application_question_id, response.response])
  );
  const answered = questions.filter((question) =>
    hasApplicationAnswer(question.response_type, answers.get(question.id))
  ).length;
  return { answered, total: questions.length };
}
