import { Secret, TOTP } from "otpauth";

// Authenticator-app codes (RFC 6238): 6 digits, 30-second steps, SHA-1, the settings every app supports.
export const TOTP_ISSUER = "Haven";
export const TOTP_PERIOD_S = 30;
/** Wrong codes allowed in one session before it's ended. */
export const MAX_MFA_FAILURES = 5;

export function newSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function totpFor(label: string, secret: string) {
  return new TOTP({ issuer: TOTP_ISSUER, label, secret: Secret.fromBase32(secret), digits: 6, period: TOTP_PERIOD_S, algorithm: "SHA1" });
}

/**
 * The 30-second step a code belongs to, allowing one step of clock drift either way, or null.
 * A code whose step is not newer than the last accepted one is a replay and is refused.
 */
export function acceptedStep(secret: string, code: string, now: number, lastUsedStep?: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = totpFor("x", secret).validate({ token: code, timestamp: now, window: 1 });
  if (delta === null) return null;
  const step = Math.floor(now / (TOTP_PERIOD_S * 1000)) + delta;
  if (lastUsedStep !== undefined && step <= lastUsedStep) return null;
  return step;
}

/** Test helper and enrollment check: the current code for a secret. */
export function codeAt(secret: string, now: number): string {
  return totpFor("x", secret).generate({ timestamp: now });
}
