// Session rules for the security milestone. Pure functions so they can be tested without a database.

/** Lock the screen after 10 minutes with no activity. Not configurable: it's a fixed rule. */
export const IDLE_LOCK_MS = 10 * 60 * 1000;
/** A full sign-in is good for 12 hours, then the person must sign in again (with MFA). */
export const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
/** Clients send activity at most this often, so the server's idle clock stays close to the truth. */
export const HEARTBEAT_MS = 60 * 1000;

export type SessionState = "active" | "needs_mfa" | "locked" | "expired" | "ended";

export type SessionLike = {
  startedAt: number;
  lastActivityAt: number;
  mfaVerifiedAt?: number;
  lockedAt?: number;
  endedAt?: number;
};

/**
 * The order matters: an ended or 12-hour-old session can never be revived by a PIN,
 * and nothing counts as active before the authenticator code was entered.
 */
export function sessionState(s: SessionLike, now: number): SessionState {
  if (s.endedAt !== undefined) return "ended";
  if (now - s.startedAt >= MAX_SESSION_MS) return "expired";
  if (s.mfaVerifiedAt === undefined) return "needs_mfa";
  if (s.lockedAt !== undefined || now - s.lastActivityAt >= IDLE_LOCK_MS) return "locked";
  return "active";
}

/** Short "Chrome on Windows" style label from a user agent, for the audit log's "from where". */
export function deviceLabel(userAgent: string | undefined, extra?: string): string | undefined {
  if (!userAgent) return extra?.slice(0, 120);
  const ua = userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "unknown device";
  const label = `${browser} on ${os}`;
  return (extra ? `${label} · ${extra}` : label).slice(0, 120);
}
