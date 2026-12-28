import type { SupabaseClient } from "@supabase/supabase-js";

import { renderRefundEmail } from "@/features/payments/refund-email";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import {
  claimRefundEmails,
  completeRefundEmail,
  MAX_REFUND_EMAIL_ATTEMPTS,
  releaseRefundEmails,
} from "@/lib/supabase-helpers/purchases";

import { runEmailDeliveryCron } from "../email-delivery-cron";

export const runtime = "nodejs";
// A full batch is paced under Resend's per-second limit (~15 seconds).
export const maxDuration = 60;

const adminDb = supabaseAdmin as unknown as SupabaseClient<Database>;

/**
 * Sends the refund emails that never went out from the Square webhook
 * (supabase/README.md, "Refund email retries"). Only the production pg_cron
 * job calls this. Memberships are refunded while student events are off, so it
 * ignores that flag, and refund emails don't count toward the bulk email cap.
 */
export function POST(request: Request) {
  return runEmailDeliveryCron(request, {
    purpose: "refund-emails",
    event: "payment.refund_email_retry",
    studentEventsOnly: false,
    batchSize: 25,
    maxAttempts: MAX_REFUND_EMAIL_ATTEMPTS,
    claim: (limit) => claimRefundEmails(adminDb, limit),
    idOf: (claim) => claim.squareRefundId,
    logFields: (claim) => ({ purchaseId: claim.purchaseId, squareRefundId: claim.squareRefundId }),
    render: async (claim, origin) => {
      const email = await renderRefundEmail(adminDb, claim.purchaseId, claim, origin);
      if (!email) throw new Error("Nothing to render for this refund.");
      return email;
    },
    complete: (id, outcome) => completeRefundEmail(adminDb, id, outcome.sent),
    release: (ids) => releaseRefundEmails(adminDb, ids),
  });
}
