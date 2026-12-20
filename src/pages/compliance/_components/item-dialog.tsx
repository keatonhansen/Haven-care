import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import {
  CADENCES, CADENCE_LABELS, CATEGORIES, LINK_KEYS, LINK_TARGETS, OWNER_ROLES, validateItem, type Cadence, type LinkKey,
} from "@/convex/complianceChecklistLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "./sign-off-dialog.tsx";

const NO_LINK = "none";

/** Add a checklist item, or edit one when `item` is given. */
export default function ItemDialog({ item, locationId, onClose }: {
  item: Doc<"compliance_items"> | null;
  locationId: Id<"locations">;
  onClose: () => void;
}) {
  const create = useMutation(api.complianceChecklist.createItem);
  const update = useMutation(api.complianceChecklist.updateItem);
  const [title, setTitle] = useState(item?.title ?? "");
  const [ruleRef, setRuleRef] = useState(item?.ruleRef ?? "");
  const [category, setCategory] = useState(item?.category ?? CATEGORIES[0]);
  const [cadence, setCadence] = useState<Cadence>(item?.cadence ?? "monthly");
  const [ownerRole, setOwnerRole] = useState(item?.ownerRole ?? OWNER_ROLES[0]);
  const [detail, setDetail] = useState(item?.detail ?? "");
  const [linkKey, setLinkKey] = useState<LinkKey | typeof NO_LINK>(item?.linkKey ?? NO_LINK);
  const [busy, setBusy] = useState(false);
  const problem = validateItem({ title, ruleRef, category, ownerRole });
  // Keep custom values from older items selectable
  const categories = CATEGORIES.includes(category as (typeof CATEGORIES)[number]) ? [...CATEGORIES] : [...CATEGORIES, category];
  const owners = OWNER_ROLES.includes(ownerRole as (typeof OWNER_ROLES)[number]) ? [...OWNER_ROLES] : [...OWNER_ROLES, ownerRole];

  const save = async () => {
    if (problem) return;
    setBusy(true);
    const fields = {
      title, ruleRef, category, cadence, ownerRole, detail: detail || undefined,
      linkKey: linkKey === NO_LINK ? undefined : linkKey,
    };
    try {
      if (item) await update({ itemId: item._id, ...fields });
      else await create({ locationId, ...fields });
      toast.success(item ? "Item updated" : "Item added");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the item."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{item ? "Edit checklist item" : "Add checklist item"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ci-title">Title</Label>
            <Input id="ci-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Exit doors unlocked and unobstructed" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ci-rule">Rule</Label>
              <Input id="ci-rule" value={ruleRef} onChange={(e) => setRuleRef(e.target.value)} placeholder="R432-270-25" />
            </div>
            <div className="space-y-1.5">
              <Label>How often</Label>
              <Select value={cadence} onValueChange={(v) => setCadence(v as Cadence)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{CADENCES.map((c) => <SelectItem key={c} value={c}>{CADENCE_LABELS[c]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Responsible</Label>
              <Select value={ownerRole} onValueChange={setOwnerRole}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{owners.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ci-detail">What counts as done</Label>
            <Textarea id="ci-detail" rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Show status from</Label>
            <Select value={linkKey} onValueChange={(v) => setLinkKey(v as LinkKey | typeof NO_LINK)}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LINK}>Nothing, sign off by hand</SelectItem>
                {LINK_KEYS.map((k) => <SelectItem key={k} value={k}>{LINK_TARGETS[k].label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || !!problem} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
