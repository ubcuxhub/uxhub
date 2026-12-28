import { portalEventUrl, renderApplicationEmail } from "@/lib/email/application-templates";
import { getBulkEmailDailyCap } from "@/lib/email/bulk-cap";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  claimApplicationEmails,
  completeApplicationEmail,
  MAX_APPLICATION_EMAIL_ATTEMPTS,
  releaseApplicationEmails,
} from "@/lib/supabase-helpers/application-emails";

import { runEmailDeliveryCron } from "../email-delivery-cron";

export const runtime = "nodejs";
// A full batch is paced under Resend's per-second limit (~15 seconds).
export const maxDuration = 60;

/**
 * Sends the application emails that are due (supabase/README.md,
 * "Application emails"). Only the production pg_cron job calls this; see
 * `runEmailDeliveryCron` for the signature, flag and pacing. It shares the
 * daily bulk email cap with the event reminders.
 */
export function POST(request: Request) {
  return runEmailDeliveryCron(request, {
    purpose: "application-emails",
    event: "application.email",
    batchSize: 25,
    studentEventsOnly: true,
    maxAttempts: MAX_APPLICATION_EMAIL_ATTEMPTS,
    claim: (limit) => claimApplicationEmails(supabaseAdmin, limit, { dailyCap: getBulkEmailDailyCap() }),
    idOf: (claim) => claim.deliveryId,
    logFields: (claim) => ({
      deliveryId: claim.deliveryId,
      applicationId: claim.applicationId,
      kind: claim.kind,
    }),
    render: (claim, origin) =>
      renderApplicationEmail({
        kind: claim.kind,
        firstName: claim.firstName,
        eventName: claim.eventName,
        eventUrl: portalEventUrl(origin, claim.eventSlug),
        offerExpiresAt: claim.offerExpiresAt,
        message: claim.message,
      }),
    complete: (id, outcome) => completeApplicationEmail(supabaseAdmin, id, outcome),
    release: (ids, reason) => releaseApplicationEmails(supabaseAdmin, ids, reason),
  });
}
