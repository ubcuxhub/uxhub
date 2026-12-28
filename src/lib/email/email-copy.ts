import { hasMessage } from "@/lib/email-messages";
import type { EventDescription } from "@/lib/event-description";

import { ctaButton, escapeHtml, renderEmailLayout, type HubboEmotion } from "./layout";
import { renderRichTextHtml } from "./rich-text";

/** One label and value in an email's details. */
export interface EmailDetail {
  label: string;
  value: string;
  /** Links the value. An http(s) URL. */
  href?: string;
}

/**
 * An event email's fixed words, in reading order. The send renders them and the
 * event's Emails tab shows them around the message box, so the two can't drift
 * apart.
 */
export interface EmailCopy {
  subject: string;
  heading: string;
  hubbo?: HubboEmotion;
  intro: string;
  /** Right below the intro, which introduces them. */
  details?: EmailDetail[];
  /** Below any custom message, which follows the intro and details. */
  paragraphs: string[];
  /** The last thing in the email. */
  button?: string;
}

/** Drops the details with nothing to say. */
export function emailDetails(details: { label: string; value: string | null | undefined; href?: string }[]): EmailDetail[] {
  return details.filter((detail): detail is EmailDetail => !!detail.value);
}

/** One label/value line inside the details block. Skipped when value is empty. */
export function detailRow(label: string, value: string | null | undefined, href?: string) {
  if (!value) return "";
  const text = href ? `<a href="${escapeHtml(href)}" style="color:#111827;">${escapeHtml(value)}</a>` : escapeHtml(value);

  return `<tr>
    <td style="padding:6px 16px 6px 0;color:#6b7280;font-size:14px;">${escapeHtml(label)}</td>
    <td style="padding:6px 0;color:#111827;font-size:14px;font-weight:500;">${text}</td>
  </tr>`;
}

function paragraph(text: string) {
  return `<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#4b5563;">${escapeHtml(text)}</p>`;
}

export function renderEmailCopy(
  copy: EmailCopy,
  { message, buttonUrl }: { message?: EventDescription | null; buttonUrl?: string } = {},
): { subject: string; html: string } {
  const rest = [
    hasMessage(message) ? renderRichTextHtml(message) : "",
    ...copy.paragraphs.map(paragraph),
    // The URL is built from our own origin and an encoded slug; escaping it
    // keeps the attribute well formed whatever it holds.
    copy.button && buttonUrl ? ctaButton({ label: copy.button, url: escapeHtml(buttonUrl) }) : "",
  ].join("");
  const details = copy.details?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0"${rest ? ' style="margin:0 0 20px;"' : ""}>${copy.details.map(({ label, value, href }) => detailRow(label, value, href)).join("")}</table>`
    : "";

  return {
    subject: copy.subject,
    html: renderEmailLayout({ heading: copy.heading, hubbo: copy.hubbo, intro: copy.intro, body: details + rest }),
  };
}
