import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { BUDGET_CATEGORIES } from "@/convex/maintBudgetLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { budgetCents, centsInput, formatCents } from "../_lib/budget.ts";

type Props = { locationId: Id<"locations">; monthly: Record<string, number>; onClose: () => void };

export default function BudgetDialog({ locationId, monthly, onClose }: Props) {
  const save = useMutation(api.maintBudget.saveBudgets);
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c.key, centsInput(monthly[c.key])])),
  );
  const [busy, setBusy] = useState(false);
  const parsed = BUDGET_CATEGORIES.map((c) => ({ key: c.key, cents: budgetCents(values[c.key] ?? "") }));
  const invalid = parsed.some((p) => p.cents === null);
  const total = parsed.reduce((s, p) => s + (p.cents ?? 0), 0);

  const submit = async () => {
    setBusy(true);
    try {
      await save({ locationId, monthly: Object.fromEntries(parsed.map((p) => [p.key, p.cents ?? 0])) });
      toast.success("Budget saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the budget"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Monthly budget</DialogTitle>
          <DialogDescription>How much you plan to spend each month. Leave a category blank if it has no budget.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {BUDGET_CATEGORIES.map((c) => {
            const bad = parsed.find((p) => p.key === c.key)?.cents === null;
            return (
              <div key={c.key} className="space-y-1.5">
                <Label htmlFor={`b-${c.key}`}>{c.label}</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                  <Input id={`b-${c.key}`} inputMode="decimal" className="pl-6" placeholder="0" aria-invalid={bad}
                    value={values[c.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [c.key]: e.target.value }))} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-sm">Total per month: <span className="font-semibold tabular-nums">{formatCents(total)}</span></p>
        {invalid && <p className="text-xs text-destructive">Enter amounts like 1500 or 1500.50</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={invalid || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}Save budget</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
