import type { LicenseStatus } from "@/convex/pestControlLogic.ts";
import type { ActivityLevel } from "@/convex/pestControlLogic.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";

export { displayDate, localToday } from "@/lib/day.ts";

export const LICENSE_STYLE: Record<LicenseStatus["level"], string> = {
  expired: LEVEL_STYLE.bad,
  expiring: LEVEL_STYLE.warn,
  ok: LEVEL_STYLE.ok,
};

export const ACTIVITY_STYLE: Record<ActivityLevel, string> = {
  none: LEVEL_STYLE.ok,
  low: LEVEL_STYLE.info,
  moderate: LEVEL_STYLE.warn,
  high: LEVEL_STYLE.bad,
};
