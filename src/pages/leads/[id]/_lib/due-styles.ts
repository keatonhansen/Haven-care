export const DUE_STYLES = {
  overdue: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  missing: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  due_soon: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
} as const;

export const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
