import { format } from "date-fns";
import type { ReqStatus } from "@/convex/trainingLogic.ts";

export const STATUS_META: Record<ReqStatus, { label: string; className: string }> = {
  complete: { label: "Current", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
  due_soon: { label: "Due soon", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  not_yet_due: { label: "In progress", className: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300" },
  overdue: { label: "Overdue", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  missing: { label: "Missing", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  not_applicable: { label: "Not required", className: "bg-muted text-muted-foreground" },
};

export const dateLabel = (d: string | null | undefined) => (d ? format(new Date(`${d}T12:00:00`), "MMM d, yyyy") : "—");
export const roleLabel = (r: string | null) => (r ? r.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Staff");
export const yearAgo = () => format(new Date(Date.now() - 365 * 86_400_000), "yyyy-MM-dd");
