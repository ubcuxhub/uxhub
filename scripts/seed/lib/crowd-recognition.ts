/**
 * How the seed tells its crowd (profile-only accounts) apart from everyone
 * else's profiles, so the prune only ever deletes crowd rows it owns.
 *
 * The default dataset's crowd lives on domains reserved for it
 * (`data/crowd.ts`), so any profile on those domains without an Auth user is
 * the seed's. The tutorial crowd shares `@example.com` with accounts people
 * sign in as, so it is recognised by its exact addresses instead: an account
 * created on camera on that domain is never mistaken for crowd.
 */

export type CrowdRecognition =
  | { kind: "domains"; domains: readonly string[] }
  | { kind: "emails"; emails: readonly string[] };

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

/** Whether `email` belongs to the crowd `crowd` describes. */
export function isCrowdMember(crowd: CrowdRecognition, email: string): boolean {
  const address = normalize(email);
  if (crowd.kind === "emails") return crowd.emails.map(normalize).includes(address);
  return crowd.domains.includes(address.split("@")[1] ?? "");
}

/**
 * The PostgREST `or` filter matching the crowd's `email` column. An empty
 * email list matches nothing.
 */
export function crowdEmailFilter(crowd: CrowdRecognition): string {
  if (crowd.kind === "domains") {
    return crowd.domains.map((domain) => `email.like.*@${domain}`).join(",");
  }
  const emails = crowd.emails.map(normalize);
  return emails.length > 0 ? `email.in.(${emails.join(",")})` : "email.in.()";
}
