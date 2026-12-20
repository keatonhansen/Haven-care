import { v } from "convex/values";

// Auto sign-out for idle devices. Shared by the backend, the settings card and the timer.

/** Idle times admins can pick, in minutes. 0 = never sign out automatically. */
export const IDLE_CHOICES = [0, 2, 5, 10, 15, 30, 60] as const;
export type IdleMinutes = (typeof IDLE_CHOICES)[number];

/** How long the "Still there?" countdown runs before signing out. */
export const WARNING_SECONDS = 60;

/** "shared" = only devices marked as shared; "all" = every device in the community. */
export const appliesToValidator = v.union(v.literal("shared"), v.literal("all"));
export type AppliesTo = "shared" | "all";

export type AutoLockRule = { idleMinutes: number; appliesTo: AppliesTo };

/** Out of the box: shared devices sign out after 15 minutes, personal devices never. */
export const DEFAULT_RULE: AutoLockRule = { idleMinutes: 15, appliesTo: "shared" };

export const isIdleChoice = (n: number): n is IdleMinutes => (IDLE_CHOICES as readonly number[]).includes(n);

/** Community choice wins, then the company default, then the built-in default. */
export function effectiveRule(company: AutoLockRule | null, community: AutoLockRule | null): AutoLockRule {
  return community ?? company ?? DEFAULT_RULE;
}

/** Minutes of idle time before sign-out on this device, or null when it never signs out. */
export function idleLimitFor(rule: AutoLockRule, sharedDevice: boolean): number | null {
  if (rule.idleMinutes <= 0) return null;
  if (rule.appliesTo === "shared" && !sharedDevice) return null;
  return rule.idleMinutes;
}

export type IdlePhase = { phase: "active" } | { phase: "warning"; secondsLeft: number } | { phase: "expired" };

/**
 * Where the countdown stands. The warning covers the last WARNING_SECONDS of the idle
 * time (or half of it for very short limits) so the total never exceeds what admins chose.
 */
export function idlePhase(idleMs: number, limitMinutes: number): IdlePhase {
  const limitMs = limitMinutes * 60_000;
  const warnMs = Math.min(WARNING_SECONDS * 1000, limitMs / 2);
  if (idleMs >= limitMs) return { phase: "expired" };
  if (idleMs >= limitMs - warnMs) return { phase: "warning", secondsLeft: Math.ceil((limitMs - idleMs) / 1000) };
  return { phase: "active" };
}

export function describeRule(rule: AutoLockRule): string {
  if (rule.idleMinutes <= 0) return "Never signs out automatically";
  const where = rule.appliesTo === "all" ? "Every device" : "Shared devices";
  return `${where} sign out after ${rule.idleMinutes} min idle`;
}

/** Shared stations with a PIN lock (instead of signing out) after this much idle time. */
export const PIN_LOCK_MINUTES = 10;

export type IdlePlan = { mode: "lock" | "sign_out"; minutes: number } | null;

/**
 * What happens to an idle device. People with a quick-unlock PIN get a lock screen after
 * PIN_LOCK_MINUTES (or sooner if the community chose a shorter time); everyone else is
 * signed out at the community's time. Devices the rule doesn't cover do nothing.
 */
export function idlePlan(rule: AutoLockRule, sharedDevice: boolean, hasPin: boolean): IdlePlan {
  const limit = idleLimitFor(rule, sharedDevice);
  if (limit === null) return null;
  return hasPin ? { mode: "lock", minutes: Math.min(limit, PIN_LOCK_MINUTES) } : { mode: "sign_out", minutes: limit };
}
