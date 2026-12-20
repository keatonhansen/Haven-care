import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Status } from "@/convex/integrationsLogic.ts";

export type Overview = NonNullable<FunctionReturnType<typeof api.integrations.overview>>;
export type SystemRow = Overview["systems"][number];

// The app keeps a light palette in both appearances, so these have no dark-mode overrides
export const STATUS_TONE: Record<Status, string> = {
  not_set_up: "bg-muted text-muted-foreground",
  in_progress: "bg-amber-100 text-amber-800",
  fallback: "bg-sky-100 text-sky-800",
  ready: "bg-violet-100 text-violet-800",
  connected: "bg-emerald-100 text-emerald-800",
  error: "bg-red-100 text-red-800",
  off: "bg-muted text-muted-foreground",
};
