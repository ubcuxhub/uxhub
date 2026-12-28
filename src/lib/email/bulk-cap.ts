import { log } from "@/lib/log";

/**
 * How many bulk emails (application decisions, offer reminders and event
 * reminders, together) may go out per UTC day. Resend's free plan allows 100 a
 * day for everything, so this leaves 30 for receipts and other single emails.
 */
export const DEFAULT_BULK_EMAIL_DAILY_CAP = 70;

/** Postgres `integer`, which the claim functions take. */
const MAX_CAP = 2_147_483_647;

/**
 * Reads `BULK_EMAIL_DAILY_CAP`: a whole number (0 holds all bulk email back),
 * or `unlimited` for no cap, returned as null. Unset or empty means the
 * default, and so does anything unreadable: a typo must not lift the cap.
 */
export function getBulkEmailDailyCap(): number | null {
  const value = (process.env.BULK_EMAIL_DAILY_CAP ?? "").trim();
  if (!value) return DEFAULT_BULK_EMAIL_DAILY_CAP;
  if (value.toLowerCase() === "unlimited") return null;
  if (/^\d+$/.test(value) && Number(value) <= MAX_CAP) return Number(value);

  log.warn("email.bulk_cap_invalid", { using: DEFAULT_BULK_EMAIL_DAILY_CAP });
  return DEFAULT_BULK_EMAIL_DAILY_CAP;
}
