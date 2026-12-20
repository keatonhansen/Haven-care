import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { money, needsWitness, parseCents, type TrustKind, type TrustMethod } from "@/convex/trustLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

const METHODS: { value: TrustMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "check", label: "Check" },
  { value: "other", label: "Other (card, transfer)" },
];

type Props = { leadId: Id<"leads">; residentName: string; kind: TrustKind; availableCents: number; onClose: () => void };

/** Record a deposit or withdrawal, with an optional receipt photo or PDF. */
export default function TransactionDialog({ leadId, residentName, kind, availableCents, onClose }: Props) {
  const record = useMutation(api.trust.record);
  const uploadUrl = useMutation(api.trust.generateUploadUrl);
  const [date, setDate] = useState(todayLocal);
  const [method, setMethod] = useState<TrustMethod>("cash");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cents = parseCents(amount);
  const tooMuch = kind === "withdrawal" && cents !== null && cents > availableCents;
  const deposit = kind === "deposit";

  const save = async () => {
    if (cents === null) return;
    setBusy(true);
    try {
      let receiptStorageId: Id<"_storage"> | undefined;
      if (file) {
        const res = await fetch(await uploadUrl(), { method: "POST", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new Error("Receipt upload failed");
        receiptStorageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      const { pending } = await record({ leadId, date, kind, method, amountCents: cents, description, receiptStorageId });
      toast.success(pending ? "Saved. A second staff member must co-sign before it posts." : deposit ? "Deposit recorded" : "Withdrawal recorded");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{deposit ? "Deposit" : "Withdrawal"} · {residentName}</DialogTitle>
          <DialogDescription>
            {deposit ? "Money received and held for the resident." : `Available: ${money(availableCents)}`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="tr-amount">Amount</Label>
              <Input id="tr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" aria-invalid={tooMuch} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-date">Date</Label>
              <Input id="tr-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          {tooMuch && <p className="text-xs text-destructive">More than the {money(availableCents)} available.</p>}
          <div className="space-y-1.5">
            <Label>Method</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as TrustMethod)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tr-desc">{deposit ? "From / purpose" : "Paid to / purpose"}</Label>
            <Input id="tr-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={deposit ? "Check from daughter for spending money" : "Haircut at salon"} />
          </div>
          <div className="space-y-1.5">
            <Label>Receipt</Label>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()} className="cursor-pointer max-w-full">
              <Paperclip className="w-4 h-4" /><span className="truncate">{file ? file.name : "Attach photo or PDF"}</span>
            </Button>
          </div>
          {needsWitness(kind, method) && (
            <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 text-xs p-2.5">
              Cash withdrawals need a second staff member to co-sign before the money leaves the balance.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={cents === null || tooMuch || !description.trim() || !date || busy} onClick={save} className="cursor-pointer">
            {busy && <Spinner />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
