import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { LabState, ResultFlag } from "@/convex/labsLogic.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";

type ResidentLab = NonNullable<FunctionReturnType<typeof api.labs.forResident>>["labs"][number];
/** The fields every lab list shares; board and history rows add the resident's name. */
export type Lab = Omit<ResidentLab, "physicianOrderLabel"> & {
  physicianOrderLabel?: string | null;
  residentName?: string;
  unit?: string | null;
};

export const STATE_STYLE: Record<LabState, string> = {
  overdue: LEVEL_STYLE.bad,
  due_soon: LEVEL_STYLE.warn,
  pending: LEVEL_STYLE.info,
  needs_review: LEVEL_STYLE.bad,
  reviewed: LEVEL_STYLE.warn,
  normal: LEVEL_STYLE.ok,
  cancelled: "bg-muted text-muted-foreground",
};

export const FLAG_TEXT: Record<ResultFlag, string> = {
  normal: "text-foreground",
  low: "text-sky-700 dark:text-sky-300 font-semibold",
  high: "text-red-700 dark:text-red-400 font-semibold",
  abnormal: "text-amber-700 dark:text-amber-300 font-semibold",
  critical: "text-red-700 dark:text-red-400 font-bold",
};

export const rangeText = (low: number | undefined, high: number | undefined) =>
  low !== undefined && high !== undefined ? `${low}–${high}` : low !== undefined ? `≥ ${low}` : high !== undefined ? `≤ ${high}` : "";
