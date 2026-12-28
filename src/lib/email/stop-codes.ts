/** Resend errors that mean "stop for now", not "this email is bad". */
export const EMAIL_STOP_CODES: ReadonlySet<string> = new Set([
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
]);
