import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";

/** Printer and fax connection status for a community; skipped until a community is picked. */
export const useIntakeStatus = (locationId: Id<"locations"> | null) =>
  useQuery(api.scanIntake.status, locationId ? { locationId } : "skip");

export type IntakeStatus = NonNullable<ReturnType<typeof useIntakeStatus>>;
