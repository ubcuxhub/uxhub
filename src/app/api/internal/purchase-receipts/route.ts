import type { SupabaseClient } from "@supabase/supabase-js";

import { renderPurchaseConfirmationEmail } from "@/features/payments/confirmation-email";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import {
  claimPurchaseReceipts,
  completePurchaseReceipt,
  fetchPurchaseById,
  MAX_PURCHASE_RECEIPT_ATTEMPTS,
  releasePurchaseReceipts,
} from "@/lib/supabase-helpers/purchases";

import { runEmailDeliveryCron } from "../email-delivery-cron";

export const runtime = "nodejs";
// A full batch is paced under Resend's per-second limit (~15 seconds).
export const maxDuration = 60;

const adminDb = supabaseAdmin as unknown as SupabaseClient<Database>;

/**
 * Sends the purchase receipts that never went out at checkout
 * (supabase/README.md, "Receipt retries"). Only the production pg_cron job
 * calls this. Memberships sell while student events are off, so it ignores
 * that flag, and receipts don't count toward the bulk email cap.
 */
export function POST(request: Request) {
  return runEmailDeliveryCron(request, {
    purpose: "purchase-receipts",
    event: "payment.receipt_retry",
    studentEventsOnly: false,
    batchSize: 25,
    maxAttempts: MAX_PURCHASE_RECEIPT_ATTEMPTS,
    claim: (limit) => claimPurchaseReceipts(adminDb, limit),
    idOf: (claim) => claim.purchaseId,
    logFields: (claim) => ({ purchaseId: claim.purchaseId, kind: claim.kind }),
    render: async (claim) => {
      const purchase = await fetchPurchaseById(adminDb, claim.purchaseId);
      const email = purchase && (await renderPurchaseConfirmationEmail(adminDb, purchase));
      if (!email) throw new Error("Nothing to render for this receipt.");
      return email;
    },
    complete: (id, outcome) => completePurchaseReceipt(adminDb, id, outcome.sent),
    release: (ids) => releasePurchaseReceipts(adminDb, ids),
  });
}
