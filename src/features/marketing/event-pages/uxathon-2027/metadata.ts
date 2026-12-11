import type { Metadata } from "next";
import { deadlineSentence, formatDeadline } from "@/features/marketing/event-pages/uxathon-2027/lib/event-data";
import type { EventRow } from "@/lib/supabase/models";

const TITLE = "UXathon 2027";
/** The Apply card's summit photo, cropped to 1200×630. */
const IMAGE = { url: "/events/uxathon-2027/og.jpg", width: 1200, height: 630, alt: "Footprints in the snow leading up a ridge to the summit at dawn" };

/** The tab title and link previews: the copy of the original site's root layout, with the event's deadline. */
export function metadata(event: EventRow): Metadata {
  const deadline = formatDeadline(event.registration_closes_at, event.requires_application);
  const description = [
    "UXathon 2027 is UBC UX Hub's 24-hour design competition: solve a real design brief and pitch it to industry judges.",
    deadline && deadlineSentence(deadline),
  ]
    .filter(Boolean)
    .join(" ");
  return {
    title: TITLE,
    description,
    openGraph: { type: "website", title: TITLE, description, siteName: "UBC UX Hub", images: [IMAGE] },
    twitter: { card: "summary_large_image", title: TITLE, description, images: [IMAGE.url] },
  };
}
