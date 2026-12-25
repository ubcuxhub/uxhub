import "server-only";

import { cache } from "react";

import { retryOnce } from "@/lib/async/retry";
import { errorFields, log } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";
import { fetchMembershipTermEndsAt } from "@/lib/supabase-helpers/app-settings";

/**
 * Request-scoped read of the club-wide membership term end.
 *
 * `(app)/layout.tsx` seeds it for every authenticated page, and pages that make
 * their own membership decisions need it too. Caching here means a layout and
 * the page it renders share one query instead of issuing two.
 *
 * This wrapper exists rather than caching the helper itself because
 * `fetchMembershipTermEndsAt` takes a `DbClient` and also runs in the browser
 * (see `@/lib/auth/user-context`), where `cache()` means nothing.
 *
 * A failed read is retried once, then thrown: selling or editing memberships
 * must not mistake "couldn't read the term end" for "no term end".
 */
export const getMembershipTermEndsAt = cache(
  async (): Promise<string | null> => {
    const supabase = await createClient();

    return retryOnce(
      () => fetchMembershipTermEndsAt(supabase),
      (error) => log.warn("membership.term_read_retried", errorFields(error)),
    );
  }
);

/**
 * The term end for display only: undefined, not an error, when it can't be
 * read, so the authenticated layout and the portal home still render. Cached
 * so one request reports the failure once.
 */
export const getMembershipTermEndsAtForDisplay = cache(
  async (): Promise<string | null | undefined> => {
    try {
      return await getMembershipTermEndsAt();
    } catch (error) {
      log.error("membership.term_read_failed", errorFields(error));
      return undefined;
    }
  }
);
