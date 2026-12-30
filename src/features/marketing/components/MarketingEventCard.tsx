import Link from "next/link";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { isCanceledEvent } from "@/features/events/lib/event-cancellation";
import { parseTierPrices } from "@/features/events/lib/tier-prices";
import { formatEventDate } from "@/lib/date";
import { formatDollars, formatPrice } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { EventRow } from "@/lib/supabase/models";

export interface MarketingEventCardProps {
  event: EventRow;
  href?: string;
  /** The link leaves the site, so it opens in a new tab. */
  external?: boolean;
  onClick?: () => void;
  className?: string;
}

export function MarketingEventCard({ event, href, external, onClick, className }: MarketingEventCardProps) {
  const formattedDate = formatEventDate(event.starts_at, { month: "short" });

  const locationDisplay = [event.location_building, event.location_room]
    .filter(Boolean)
    .join(" ");

  // This card doesn't know the memberships by name, so it only says that their prices differ.
  const pricesVary = Object.values(parseTierPrices(event.tier_prices)).some((price) => price !== event.member_price);

  return (
    <Card
      className={cn(
        // Flush image: no top padding, and the card's own radius clips it.
        "gap-4 overflow-hidden pt-0 pb-5 shadow-none transition-colors",
        onClick && "cursor-pointer hover:border-muted-foreground",
        className,
      )}
      onClick={onClick}
    >
      {event.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={event.image_url}
          alt={event.name}
          className="aspect-video w-full object-cover"
        />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center bg-muted text-small text-muted-foreground">
          No image
        </div>
      )}

      <CardHeader className="gap-1">
        {/* Listed with the badge until it ends, then as any past event. */}
        {isCanceledEvent(event) && <StatusBadge status="canceled" className="mb-1" />}
        <CardTitle className="line-clamp-1 text-subheading">
          {event.name}
        </CardTitle>
        <CardDescription className="flex flex-col gap-0.5 text-small text-muted-foreground">
          {formattedDate && <span>{formattedDate}</span>}
          {locationDisplay && (
            <span className="line-clamp-1">{locationDisplay}</span>
          )}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <p className="line-clamp-3 text-small text-muted-foreground">
          {event.short_description || event.description}
        </p>
      </CardContent>

      <CardFooter className="mt-auto">
        {href ? (
          <Button asChild className="w-full">
            {external ? (
              <a href={href} target="_blank" rel="noopener noreferrer">View event</a>
            ) : (
              <Link href={href}>View event</Link>
            )}
          </Button>
        ) : (
          <div className="text-small font-medium text-foreground">
            {formatPrice(Number(event.regular_price))}
            {pricesVary ? (
              <span className="ml-1 font-normal text-muted-foreground">/ member prices vary</span>
            ) : event.member_price !== event.regular_price && (
              <span className="ml-1 font-normal text-muted-foreground">
                / {formatDollars(Number(event.member_price ?? 0))} member
              </span>
            )}
          </div>
        )}
      </CardFooter>
    </Card>
  );
}
