import "server-only";

import { revalidatePath } from "next/cache";

/**
 * Refresh the public pages that list events after an admin changes one: every
 * page under /events, and the homepage's upcoming-events preview. Both are
 * cached (`revalidate` on each page), so without this an edit waits for the
 * timer. The homepage's timer is an hour: see `src/app/(marketing)/page.tsx`.
 */
export function revalidatePublicEvents() {
  revalidatePath("/events", "layout");
  revalidatePath("/");
}
