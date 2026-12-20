import { budgetLevel } from "@/convex/maintBudgetLogic.ts";
import { cn } from "@/lib/utils.ts";
import { BAR_STYLE, TEXT_STYLE, formatCents } from "../_lib/budget.ts";

type Props = { label: string; spentCents: number; budgetCents: number; large?: boolean };

/** Spent vs budget: green, amber from 85%, red once over. */
export default function BudgetBar({ label, spentCents, budgetCents, large }: Props) {
  const level = budgetLevel(spentCents, budgetCents);
  const pct = budgetCents > 0 ? Math.min(100, (spentCents / budgetCents) * 100) : spentCents > 0 ? 100 : 0;
  const left = budgetCents - spentCents;
  const status = budgetCents <= 0
    ? spentCents > 0 ? "No budget set" : "No budget"
    : left < 0 ? `${formatCents(-left)} over` : `${formatCents(left)} left`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline gap-2">
        <p className={cn("flex-1 min-w-0 truncate", large ? "text-base font-semibold" : "text-sm font-medium")}>{label}</p>
        <p className={cn("text-xs tabular-nums shrink-0", TEXT_STYLE[level])}>{status}</p>
      </div>
      <div
        className={cn("w-full rounded-full bg-muted overflow-hidden", large ? "h-3" : "h-2")}
        role="progressbar" aria-label={`${label} spending`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      >
        <div className={cn("h-full rounded-full transition-all", BAR_STYLE[level])} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {formatCents(spentCents)} spent{budgetCents > 0 && <> of {formatCents(budgetCents)} ({Math.round((spentCents / budgetCents) * 100)}%)</>}
      </p>
    </div>
  );
}
