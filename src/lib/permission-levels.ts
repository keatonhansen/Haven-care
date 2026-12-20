import type { Level } from "@/convex/permissionsLogic.ts";

// The app keeps a light palette in both appearances, so these colors have no dark-mode overrides
export const LEVEL_TONE: Record<Level, string> = {
  none: "bg-muted text-muted-foreground",
  view: "bg-sky-100 text-sky-800",
  edit: "bg-emerald-100 text-emerald-800",
  manage: "bg-violet-100 text-violet-800",
};

export const CHANGED_BADGE = "bg-amber-100 text-amber-800";

/** Applied only to the selected option in a level picker. */
export const LEVEL_TONE_ON: Record<Level, string> = {
  none: "data-[state=on]:bg-muted data-[state=on]:text-foreground",
  view: "data-[state=on]:bg-sky-100 data-[state=on]:text-sky-800",
  edit: "data-[state=on]:bg-emerald-100 data-[state=on]:text-emerald-800",
  manage: "data-[state=on]:bg-violet-100 data-[state=on]:text-violet-800",
};

export const LEVEL_SHORT: Record<Level, string> = { none: "—", view: "V", edit: "E", manage: "M" };

export const COMPANY = "company";
