import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Receipt, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { CATEGORY_LABEL, isBudgetCategory } from "@/convex/maintBudgetLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { displayDate, formatCents } from "../_lib/budget.ts";

type Expense = Doc<"maint_expenses"> & { canDelete: boolean };
type Props = { expenses: Expense[]; onLog: () => void };

const categoryText = (c: string) => (isBudgetCategory(c) ? CATEGORY_LABEL[c] : c);

export default function ExpenseLog({ expenses, onLog }: Props) {
  const remove = useMutation(api.maintBudget.deleteExpense);
  const { confirm, ConfirmDialog } = useConfirm();

  if (expenses.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Receipt /></EmptyMedia>
          <EmptyTitle>No expenses this month</EmptyTitle>
          <EmptyDescription>Log purchases and invoices to track spending against the budget.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent><Button size="sm" onClick={onLog} className="cursor-pointer">Log an expense</Button></EmptyContent>
      </Empty>
    );
  }

  const onDelete = async (id: Id<"maint_expenses">, e: Expense) => {
    if (!(await confirm({ title: "Remove this expense?", description: `${e.description} (${formatCents(e.amountCents)}) will be removed from the log.`, confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id });
      toast.success("Expense removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the expense"));
    }
  };

  return (
    <div className="rounded-xl border bg-card divide-y">
      {ConfirmDialog}
      {expenses.map((e) => (
        <div key={e._id} className="flex items-start gap-3 p-3 sm:px-4">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium break-words">{e.description}</p>
            <p className="text-xs text-muted-foreground">
              {displayDate(e.date)}{e.vendorName && <> · {e.vendorName}</>} · Logged by {e.loggedByName}
            </p>
          </div>
          <Badge variant="secondary" className="shrink-0 hidden sm:inline-flex">{categoryText(e.category)}</Badge>
          <p className="text-sm font-semibold tabular-nums shrink-0">{formatCents(e.amountCents)}</p>
          {e.canDelete && (
            <Button size="icon" variant="ghost" className="h-7 w-7 -my-1 cursor-pointer" aria-label="Remove expense" onClick={() => onDelete(e._id, e)}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
