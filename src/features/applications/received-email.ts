import "server-only";

import { EmailSendError, sendEmail } from "@/lib/email/client";
import { portalApplicationUrl, renderApplicationEmail } from "@/lib/email/application-templates";
import { EMAIL_STOP_CODES } from "@/lib/email/stop-codes";
import { errorFields, log } from "@/lib/log";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  claimReceivedApplicationEmail,
  completeApplicationEmail,
  releaseApplicationEmails,
  type ReceivedEmailClaim,
} from "@/lib/supabase-helpers/application-emails";
import type { EventRow, UserInfoRow } from "@/lib/supabase/models";

/**
 * Records and claims the "we received your application" email. Once this
 * returns a claim, the email is in the application email queue: if the send
 * below fails or never runs, the scheduled job retries it for two days
 * (supabase/README.md, "Application emails"). Never throws. Null means don't
 * send: the event switched this email off, it was recorded before, or it
 * couldn't be recorded, and an unrecorded send could go out twice.
 */
export async function claimApplicationReceivedEmail(
  applicationId: string
): Promise<ReceivedEmailClaim | null> {
  try {
    return await claimReceivedApplicationEmail(supabaseAdmin, applicationId);
  } catch (error) {
    log.error("application.received_email_claim_failed", { applicationId, ...errorFields(error) });
    return null;
  }
}

export interface ApplicationReceivedEmailInput {
  claim: ReceivedEmailClaim;
  applicationId: string;
  event: Pick<EventRow, "name" | "slug">;
  user: Pick<UserInfoRow, "email" | "first_name">;
  /** The site origin the applicant submitted from, null when unknown. */
  origin: string | null;
}

/**
 * Sends a claimed email and records the outcome. A failure counts as the first
 * of the job's five attempts; a rate limit, a quota error or a missing key or
 * origin hands it back uncounted. Never throws: the application is already
 * submitted. Logs carry ids and codes only.
 */
export async function sendApplicationReceivedEmail({
  claim,
  applicationId,
  event,
  user,
  origin,
}: ApplicationReceivedEmailInput): Promise<void> {
  const { deliveryId, decisionsReleaseAt, message } = claim;
  let failure: { code: string; counted: boolean } | null = null;

  if (!origin) {
    log.warn("application.received_email_skipped", { applicationId, reason: "no_origin" });
    failure = { code: "NO_ORIGIN", counted: false };
  } else {
    try {
      const { subject, html } = renderApplicationEmail({
        kind: "received",
        firstName: user.first_name,
        eventName: event.name,
        eventUrl: portalApplicationUrl(origin, event.slug),
        offerExpiresAt: null,
        decisionsReleaseAt,
        message,
      });
      // false: no RESEND_API_KEY (local), which `sendEmail` already logs.
      if (await sendEmail({ html, subject, to: user.email })) {
        log.info("application.received_email_sent", { applicationId });
      } else {
        failure = { code: "NOT_CONFIGURED", counted: false };
      }
    } catch (error) {
      const code = error instanceof EmailSendError ? error.code : "SEND_FAILED";
      failure = { code, counted: !EMAIL_STOP_CODES.has(code) };
      log.warn("application.received_email_failed", {
        applicationId,
        code,
        ...errorFields(error),
      });
    }
  }

  try {
    if (!failure) {
      await completeApplicationEmail(supabaseAdmin, deliveryId, { sent: true });
    } else if (failure.counted) {
      await completeApplicationEmail(supabaseAdmin, deliveryId, {
        sent: false,
        errorCode: failure.code,
      });
    } else {
      await releaseApplicationEmails(supabaseAdmin, [deliveryId], failure.code);
    }
  } catch (error) {
    // The claim goes stale and the job retries it after 15 minutes, so an
    // email that did go out may arrive twice; that beats never.
    log.error("application.received_email_record_failed", {
      applicationId,
      ...errorFields(error),
    });
  }
}
