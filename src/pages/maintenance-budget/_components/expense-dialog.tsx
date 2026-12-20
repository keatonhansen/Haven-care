import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { BUDGET_CATEGORIES, validateExpense } from "@/convex/maintBudgetLogic.ts";
import type { BudgetCategory } from "@/convex/maintBudgetLogic.ts";
import { parseCents } from "@/convex/trustLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { localToday } from "../_lib/budget.ts";

type Props = { locationId: Id<"locations">; onClose: () => void };

export default function ExpenseDialog({ locationId, onClose }: Props) {
  const log = useMutation(api.maintBudget.logExpense);
  const vendors = useQuery(api.vendors.list, { activeOnly: true });
  const [date, setDate] = useState(localToday);
  const [category, setCategory] = useState<BudgetCategory>("repairs");
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const amountCents = parseCents(amount.replace(/,/g, "")) ?? 0;
  const error = validateExpense({ date, category, vendorName: vendorName.trim(), description, amountCents }, localToday());

  const submit = async () => {
    setBusy(true);
    try {
      await log({ locationId, date, category, vendorName: vendorName.trim() || undefined, description: description.trim(), amountCents });
      toast.success("Expense logged");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the expense"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log an expense</DialogTitle>
          <DialogDescription>Each purchase or invoice counts against that month's budget.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ex-date">Date</Label>
              <Input id="ex-date" type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as BudgetCategory)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BUDGET_CATEGORIES.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-vendor">Vendor (optional)</Label>
            <Input id="ex-vendor" list="ex-vendors" value={vendorName} onChange={(e) => setVendorName(e.target.value)} maxLength={160} placeholder="Pick from your vendors or type a store" />
            <datalist id="ex-vendors">{vendors?.map((v) => <option key={v._id} value={v.name} />)}</datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-desc">What for</Label>
            <Input id="ex-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={160} placeholder="Furnace filters, 24 pack" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ex-amount">Amount</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
              <Input id="ex-amount" inputMode="decimal" className="pl-6" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="129.99" />
            </div>
          </div>
          {description.trim() && amount && error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}Log expense</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
