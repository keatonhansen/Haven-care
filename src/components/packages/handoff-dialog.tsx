import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { LIMITS } from "@/convex/packageLogLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { itemTitle, type ResidentGroup } from "./package-format.ts";

type Props = { group: ResidentGroup; onClose: () => void };

/** Records who picked up a resident's waiting items and which staff member handed them off. */
export default function HandoffDialog({ group, onClose }: Props) {
  const deliver = useMutation(api.packageLog.deliver);
  const [selected, setSelected] = useState(() => new Set(group.items.map((i) => i._id)));
  const [handedTo, setHandedTo] = useState(group.residentName);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: (typeof group.items)[number]["_id"]) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handedTo.trim()) return setError("Say who picked it up");
    if (selected.size === 0) return setError("Pick at least one item");
    setBusy(true);
    try {
      const n = await deliver({ ids: [...selected], handedTo: handedTo.trim(), note: note.trim() || undefined });
      toast.success(n === 0 ? "Already handed off" : `${n} item${n === 1 ? "" : "s"} handed to ${handedTo.trim()}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't record the hand-off"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Hand off to {group.residentName}</DialogTitle>
          <DialogDescription>Check the items being picked up. Your name is saved as the staff member who handed them off.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            {group.items.map((item) => (
              <label key={item._id} className="flex items-start gap-3 rounded-lg border p-2.5 cursor-pointer hover:bg-accent/50">
                <Checkbox checked={selected.has(item._id)} onCheckedChange={() => toggle(item._id)} className="mt-0.5 cursor-pointer" />
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{itemTitle(item)}</span>
                  {item.description && <span className="block text-muted-foreground truncate">{item.description}</span>}
                  {item.storedAt && <span className="block text-xs text-muted-foreground">Stored: {item.storedAt}</span>}
                </span>
              </label>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="handed-to">Picked up by</Label>
            <Input id="handed-to" value={handedTo} maxLength={LIMITS.handedTo} onChange={(e) => { setHandedTo(e.target.value); setError(null); }} placeholder="Jane Doe, or her daughter Susan" />
            <p className="text-xs text-muted-foreground">The resident, or the family member or staff member taking it to them.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="handoff-note">Note <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Textarea id="handoff-note" rows={2} value={note} maxLength={LIMITS.note} onChange={(e) => setNote(e.target.value)} placeholder="Delivered to apartment" />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
            <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}Hand off {selected.size}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
