import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";

export type Board = NonNullable<FunctionReturnType<typeof api.council.board>>;
export type StaffOption = Board["staff"][number];
export type Concern = Doc<"council_concerns">;
export type Meeting = Doc<"council_meetings">;

export const CONCERN_STATUS_STYLE: Record<Concern["status"], string> = {
  open: LEVEL_STYLE.bad,
  in_progress: LEVEL_STYLE.info,
  resolved: LEVEL_STYLE.ok,
};

export const MEETING_STATUS: Record<Meeting["status"], { label: string; className: string }> = {
  scheduled: { label: "Scheduled", className: LEVEL_STYLE.info },
  held: { label: "Minutes recorded", className: LEVEL_STYLE.ok },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
};

/** "2:00 PM" from "14:00". */
export function timeLabel(hhmm: string | undefined): string | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${suffix}`;
}
