import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Plus, Trash2, Wallet } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { errorMessage } from "@/lib/physician-orders.ts";
import { SOURCE_LABELS, SPEND_SOURCES, formatMoney, type SpendSource } from "@/lib/sales-intel.ts";

type Props = { locationId?: Id<"locations">; isCorporate: boolean };

function SpendDialog({ open, onClose, editing, locationId, isCorporate }: Props & { open: boolean; onClose: () => void; editing: Doc<"marketing_spend"> | null }) {
  const save = useMutation(api.salesIntel.saveSpend);
  const [source, setSource] = useState<SpendSource>(editing?.source ?? "website");
  const [month, setMonth] = useState(editing?.month ?? new Date().toISOString().slice(0, 7));
  const [amount, setAmount] = useState(editing ? String(editing.amount) : "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [saving, setSaving] = useState(false);
  const num = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(num) && num >= 0 && /^\d{4}-\d{2}$/.test(month);

  const submit = async () => {
    setSaving(true);
    try {
      await save({ id: editing?._id, source, month, amount: num, note: note || undefined, locationId: editing?.locationId ?? locationId });
      toast.success("Spend saved");
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "Could not save spend"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit spend" : "Add marketing spend"}</DialogTitle>
          <DialogDescription>
            What you spent on a lead source in a month.{isCorporate && !locationId && !editing ? " Saved as company-wide spend." : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Source</Label>
            <Select value={source} onValueChange={(v) => setSource(v as SpendSource)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{SPEND_SOURCES.map((s) => <SelectItem key={s} value={s}>{SOURCE_LABELS[s]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Month</Label>
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Amount ($)</Label>
              <Input type="number" min={0} placeholder="1200" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Note (optional)</Label>
            <Input placeholder="A Place for Mom referral fees" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={!valid || saving}>{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SpendManager({ locationId, isCorporate }: Props) {
  const rows = useQuery(api.salesIntel.listSpend, locationId ? { locationId } : {});
  const remove = useMutation(api.salesIntel.deleteSpend);
  const [dialog, setDialog] = useState<{ editing: Doc<"marketing_spend"> | null } | null>(null);

  const handleDelete = async (id: Id<"marketing_spend">) => {
    try {
      await remove({ id });
      toast.success("Spend removed");
    } catch (err) {
      toast.error(errorMessage(err, "Could not remove spend"));
    }
  };

  if (rows === undefined) {
    return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Enter monthly spend per source to calculate cost per lead and per move-in.</p>
        <Button size="sm" className="shrink-0" onClick={() => setDialog({ editing: null })}><Plus className="w-4 h-4 mr-1.5" /> Add</Button>
      </div>
      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Wallet /></EmptyMedia>
            <EmptyTitle>No spend recorded</EmptyTitle>
            <EmptyDescription>Add what you spend on websites, referral services and ads to see cost per lead.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button size="sm" onClick={() => setDialog({ editing: null })}>Add spend</Button></EmptyContent>
        </Empty>
      ) : (
        <div className="border rounded-xl bg-card divide-y overflow-hidden">
          {rows.map((r) => (
            <div key={r._id} className="flex items-center gap-3 px-4 py-2.5">
              <button type="button" onClick={() => setDialog({ editing: r })} className="flex-1 min-w-0 text-left cursor-pointer">
                <p className="text-sm font-medium truncate">{SOURCE_LABELS[r.source]} · {format(parseISO(`${r.month}-01`), "MMM yyyy")}</p>
                {r.note && <p className="text-xs text-muted-foreground truncate">{r.note}</p>}
              </button>
              <span className="text-sm font-semibold tabular-nums">{formatMoney(r.amount)}</span>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleDelete(r._id)} aria-label="Remove spend">
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
      {dialog && (
        <SpendDialog
          key={dialog.editing?._id ?? "new"}
          open
          onClose={() => setDialog(null)}
          editing={dialog.editing}
          locationId={locationId}
          isCorporate={isCorporate}
        />
      )}
    </div>
  );
}
