import { ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { Shift } from "@/convex/careChartingLogic.ts";

/** Which handoff a card reads and writes. */
export type Target = { date: string; shift: Shift; locationId: Id<"locations"> };

export const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError && typeof (err.data as { message?: unknown })?.message === "string"
    ? (err.data as { message: string }).message
    : fallback;
