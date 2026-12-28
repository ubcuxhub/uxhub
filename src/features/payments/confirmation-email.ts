import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { PurchaseRow } from "@/lib/supabase/models";
import { fetchEventEmailMessage } from "@/lib/supabase-helpers/event-emails";
import { fetchEventById } from "@/lib/supabase-helpers/events";
import { errorFields, log } from "@/lib/log";
import { fetchMembershipTypeById } from "@/lib/supabase-helpers/memberships";
import {
  claimPurchaseConfirmationEmail,
  fetchPurchaseById,
  releasePurchaseConfirmationEmailClaim,
  updatePurchase,
} from "@/lib/supabase-helpers/purchases";
import {
  fetchUserInfoContactById,
  fetchUserMembershipExpiryById,
} from "@/lib/supabase-helpers/users";
import { fetchMembershipTermEndsAt } from "@/lib/supabase-helpers/app-settings";
import { getEffectiveMembershipExpiry } from "@/features/memberships/lib/expiry";
import { sendEmail } from "@/lib/email/client";
import {
  renderEventConfirmationEmail,
  renderMembershipConfirmationEmail,
} from "@/lib/email/templates";
import { formatUserName } from "@/lib/user-name";

/**
 * A completed purchase's confirmation email, or null when there is nobody or
 * nothing to write about. Shared with the receipt retry job
 * (`/api/internal/purchase-receipts`).
 */
export async function renderPurchaseConfirmationEmail(
  adminDb: SupabaseClient<Database>,
  purchase: PurchaseRow
): Promise<{ html: string; subject: string; to: string } | null> {
  const recipient = await fetchUserInfoContactById(adminDb, purchase.user_id);

  if (!recipient?.email) {
    return null;
  }

  let rendered: { html: string; subject: string } | null = null;

  if (purchase.kind === "membership" && purchase.membership_type_id) {
    const membershipType = await fetchMembershipTypeById(
      adminDb,
      purchase.membership_type_id
    );

    if (membershipType) {
      /**
       * Read back the expiry fulfillment stamped on the member rather than
       * recomputing it, and cap it the same way every other surface does, so
       * the date in the receipt is the date the app will honor.
       */
      const [member, termEndsAt] = await Promise.all([
        fetchUserMembershipExpiryById(adminDb, purchase.user_id),
        fetchMembershipTermEndsAt(adminDb),
      ]);

      rendered = renderMembershipConfirmationEmail({
        expiresAt: getEffectiveMembershipExpiry(member, termEndsAt),
        membershipType,
        purchase,
        userName: formatUserName(recipient),
      });
    }
  } else if (purchase.kind === "event_ticket" && purchase.event_id) {
    const [event, message] = await Promise.all([
      fetchEventById(adminDb, purchase.event_id),
      fetchEventEmailMessage(adminDb, purchase.event_id, "registration_confirmed"),
    ]);

    if (event) {
      rendered = renderEventConfirmationEmail({
        event,
        message,
        purchase,
        userName: formatUserName(recipient),
      });
    }
  }

  return rendered && { ...rendered, to: recipient.email };
}

/**
 * Best-effort purchase confirmation email. Called from fulfillment, which runs
 * from both the synchronous checkout and the Square webhook. An atomic attempt
 * claim keeps concurrent passes to one send per purchase, and a failed send
 * hands the claim back so a later pass, or the receipt retry job, can retry.
 * Never throws: the payment has already succeeded by this point.
 */
export async function sendPurchaseConfirmationEmail(
  adminDb: SupabaseClient<Database>,
  purchaseId: string
) {
  try {
    const purchase = await fetchPurchaseById(adminDb, purchaseId);

    if (
      !purchase ||
      purchase.status !== "completed" ||
      purchase.confirmation_email_sent_at ||
      purchase.confirmation_email_attempted_at
    ) {
      return;
    }

    const rendered = await renderPurchaseConfirmationEmail(adminDb, purchase);

    if (!rendered) {
      return;
    }

    const claimedPurchase = await claimPurchaseConfirmationEmail(
      adminDb,
      purchase.id
    );

    if (!claimedPurchase) {
      return;
    }

    let emailSent = false;

    try {
      emailSent = await sendEmail({
        html: rendered.html,
        subject: rendered.subject,
        to: rendered.to,
      });
    } finally {
      if (!emailSent) {
        await releasePurchaseConfirmationEmailClaim(
          adminDb,
          claimedPurchase.id
        ).catch((error) => {
          log.error("email.confirmation_claim_release_failed", {
            purchaseId: claimedPurchase.id,
            ...errorFields(error),
          });
        });
      }
    }

    if (!emailSent) {
      return;
    }

    await updatePurchase(adminDb, claimedPurchase.id, {
      confirmation_email_sent_at: new Date().toISOString(),
    });
  } catch (error) {
    log.error("email.confirmation_send_failed", errorFields(error));
  }
}
