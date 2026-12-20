/**
 * The sign-in id Haven files a person under (`users.tokenIdentifier`).
 *
 * Clerk (and the old Hercules sign-in) give one tokenIdentifier per person. Convex Auth gives one
 * per sign-in session ("<site>|<userId>|<sessionId>"), so for Convex Auth tokens the session part
 * is dropped, leaving "<site>|<userId>", which stays the same every time that person signs in.
 */
export function stableToken(identity: { tokenIdentifier: string; issuer: string }): string {
  const site = process.env.CONVEX_SITE_URL;
  if (!site || identity.issuer !== site) return identity.tokenIdentifier;
  const parts = identity.tokenIdentifier.split("|");
  return parts.length >= 3 ? parts.slice(0, -1).join("|") : identity.tokenIdentifier;
}

/** The tokenIdentifier Convex Auth users are filed under: "<site>|<userId>". */
export function convexAuthToken(userId: string): string {
  return `${process.env.CONVEX_SITE_URL}|${userId}`;
}
