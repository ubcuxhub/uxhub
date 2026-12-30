import { formatCents } from "@/lib/money";

import { ctaButton, escapeHtml, renderEmailLayout } from "./layout";
import { detailRow, emailDetails, type EmailCopy } from "./email-copy";

/**
 * The email a buyer gets for each completed Square refund on one of their
 * purchases (docs/event-states.md, "Refunds"). It says what was refunded and
 * when to expect it, and nothing the purchase history doesn't already show.
 * No card details or Square IDs.
 */

export interface RefundIssuedEmailInput {
  kind: "event_ticket" | "membership";
  /** The event's or membership tier's name. */
  itemName: string;
  /** Empty when unknown: the greeting falls back to "Hi there". */
  userName: string;
  /** This refund's amount. */
  refundCents: number;
  /** What the buyer paid for the purchase. */
  paidCents: number;
  /** Everything refunded on the purchase so far, this refund included. */
  totalRefundedCents: number;
  currency: string;
  /**
   * An event ticket that no longer exists: taken back by a full refund, or
   * voided by UX Hub execs. A ticket kept because it was already checked in
   * is still valid.
   */
  ticketNoLongerValid: boolean;
  /** Absolute link to the buyer's purchase history, or null to leave it out. */
  purchasesUrl: string | null;
  /** The purchase's own ID, as the receipt shows it. */
  orderId: string;
}

/** "$12.50 CAD": the receipts' amount, with the currency spelled out. */
export function formatRefundAmount(amountCents: number, currency: string) {
  return formatCents(amountCents, { currency, withCode: true });
}

/** The buyer's purchase history: the Purchases tab of the settings dialog. */
export function purchaseHistoryUrl(origin: string) {
  return `${origin}/portal#settings/purchases`;
}

function paragraph(text: string) {
  return `<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#4b5563;">${escapeHtml(text)}</p>`;
}

/** The email's words. The event's Emails tab previews them too. */
export function refundIssuedCopy({
  kind,
  itemName,
  userName,
  refundCents,
  paidCents,
  totalRefundedCents,
  currency,
  ticketNoLongerValid,
  purchasesUrl,
  orderId,
}: RefundIssuedEmailInput): EmailCopy {
  const full = refundCents >= paidCents;
  const amount = formatRefundAmount(refundCents, currency);
  const name = userName.trim();
  const hi = name ? `Hi ${name}` : "Hi there";
  const what = kind === "event_ticket" ? `your ticket for ${itemName}` : `your ${itemName} membership`;

  return {
    subject: `Your refund for ${itemName}`,
    heading: "Your refund is on its way",
    hubbo: "resting",
    intro: full
      ? `${hi}, we’ve refunded ${what} in full.`
      : `${hi}, we’ve refunded part of what you paid for ${what}.`,
    details: emailDetails([
      { label: kind === "event_ticket" ? "Event" : "Membership", value: itemName },
      { label: "Amount refunded", value: amount },
      { label: "Refund", value: full ? "Full refund" : "Partial refund" },
      {
        label: "Refunded so far",
        value: full
          ? null
          : `${formatRefundAmount(Math.min(totalRefundedCents, paidCents), currency)} of ${formatRefundAmount(paidCents, currency)}`,
      },
      { label: "Order ID", value: orderId },
    ]),
    paragraphs: [
      ...(kind === "event_ticket" && ticketNoLongerValid ? [`Your ticket for ${itemName} is no longer valid.`] : []),
      "Refunds usually take 5–10 business days to appear, depending on your bank.",
    ],
    ...(purchasesUrl ? { button: "View your purchases" } : {}),
  };
}

export function renderRefundIssuedEmail(input: RefundIssuedEmailInput): { subject: string; html: string } {
  const { subject, heading, hubbo, intro, details = [], paragraphs, button } = refundIssuedCopy(input);
  return {
    subject,
    html: renderEmailLayout({
      heading,
      hubbo,
      intro,
      body: [
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${details.map(({ label, value }) => detailRow(label, value)).join("")}</table>`,
        ...paragraphs.map(paragraph),
        button && input.purchasesUrl ? ctaButton({ label: button, url: escapeHtml(input.purchasesUrl) }) : "",
      ].join(""),
    }),
  };
}
