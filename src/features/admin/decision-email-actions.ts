"use server";

import { headers } from "next/headers";

import { requireAdmin } from "@/lib/auth/guards";
import { isDecisionKind, isMessageTooLong, parseDecisionMessage, type DecisionKind } from "@/lib/decision-messages";
import { isTimestamptz } from "@/features/admin/lib/event-publication";
import { portalEventUrl, renderApplicationEmail } from "@/lib/email/application-templates";
import { EmailSendError, sendEmail } from "@/lib/email/client";
import type { EventDescription } from "@/lib/event-description";
import { getHeadersOrigin } from "@/lib/http/request-origin";
import { errorFields, log } from "@/lib/log";

export interface TestDecisionEmailInput {
  kind: DecisionKind;
  /** As typed in the Emails tab, saved or not. */
  message: EventDescription | null;
  eventName: string;
  eventSlug: string;
  confirmationDeadline: string | null;
}

export type TestDecisionEmailResult = { ok: true; sentTo: string } | { ok: false; error: string };

const SEND_FAILED = "Couldn’t send the test email. Try again.";

/**
 * Sends one decision email, exactly as an applicant would get it, to the
 * signed-in exec and nobody else: the address is never taken from the input.
 * It touches no application and no delivery record.
 */
export async function sendTestDecisionEmailAction(input: TestDecisionEmailInput): Promise<TestDecisionEmailResult> {
  const user = await requireAdmin();
  if (!user.email) return { ok: false, error: "Your account has no email address." };

  const message = parseDecisionMessage(input.message);
  const deadline = input.confirmationDeadline;
  if (
    !isDecisionKind(input.kind) ||
    message === undefined ||
    typeof input.eventName !== "string" ||
    typeof input.eventSlug !== "string" ||
    (deadline !== null && !isTimestamptz(deadline))
  ) {
    return { ok: false, error: SEND_FAILED };
  }
  if (isMessageTooLong(message)) return { ok: false, error: "Shorten the message before sending a test." };

  try {
    const origin = getHeadersOrigin(await headers());
    if (!origin) return { ok: false, error: SEND_FAILED };
    const { subject, html } = renderApplicationEmail({
      kind: input.kind,
      firstName: user.first_name ?? "",
      eventName: input.eventName.trim().slice(0, 200) || "Untitled event",
      eventUrl: input.eventSlug ? portalEventUrl(origin, input.eventSlug) : `${origin}/portal/events`,
      offerExpiresAt: input.kind === "accepted" ? deadline : null,
      message,
    });
    const sent = await sendEmail({ html, subject: `[Test] ${subject}`, to: user.email });
    // No RESEND_API_KEY, as in local development.
    if (!sent) return { ok: false, error: "Email isn’t set up in this environment." };
    return { ok: true, sentTo: user.email };
  } catch (error) {
    log.warn("admin.test_decision_email_failed", {
      userId: user.id,
      ...(error instanceof EmailSendError ? { code: error.code } : errorFields(error)),
    });
    return { ok: false, error: SEND_FAILED };
  }
}
