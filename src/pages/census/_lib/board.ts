import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { RoomStatus } from "@/convex/availabilityLogic.ts";

export type BoardData = NonNullable<FunctionReturnType<typeof api.rooms.board>>;
export type BoardRoom = BoardData["rooms"][number];
export type WaitlistData = NonNullable<FunctionReturnType<typeof api.waitlist.list>>;
export type WaitlistRow = WaitlistData["rows"][number];

export const STATUS_ORDER: RoomStatus[] = ["available", "reserved", "maintenance", "occupied"];

export const STATUS_STYLES: Record<RoomStatus, { card: string; badge: string; dot: string }> = {
  available: {
    card: "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  reserved: {
    card: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  maintenance: {
    card: "border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/30",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
    dot: "bg-rose-500",
  },
  occupied: {
    card: "bg-card",
    badge: "bg-secondary text-secondary-foreground",
    dot: "bg-primary",
  },
};

/** "12 days left", "moves out today", "3 days past". */
export const noticeText = (n: number | null) =>
  n === null ? "" : n === 0 ? "moves out today" : n > 0 ? `${n} day${n === 1 ? "" : "s"} left` : `${-n} day${n === -1 ? "" : "s"} past`;

export const NOTICE_BADGE = "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300";

export const daysText = (n: number | null) => (n === null ? null : n <= 0 ? "since today" : n === 1 ? "1 day" : `${n} days`);

/** YYYY-MM-DD that many days from today, in the viewer's time zone. */
export function addDaysLocal(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
