import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { PARTNER_TYPE_LABELS, PARTNER_TYPES, partnerProblem, type PartnerType } from "@/convex/carePartnersLogic.ts";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type Partner = NonNullable<FunctionReturnType<typeof api.carePartners.list>>["partners"][number];

type Form = {
  name: string; type: PartnerType; contactName: string; phone: string; fax: string;
  email: string; address: string; website: string; notes: string; shared: boolean;
};

const blank: Form = { name: "", type: "home_health", contactName: "", phone: "", fax: "", email: "", address: "", website: "", notes: "", shared: false };

const fromPartner = (p: Partner): Form => ({
  name: p.name, type: p.type, contactName: p.contactName ?? "", phone: p.phone ?? "", fax: p.fax ?? "",
  email: p.email ?? "", address: p.address ?? "", website: p.website ?? "", notes: p.notes ?? "", shared: p.shared,
});

type TextKey = Exclude<keyof Form, "type" | "shared" | "notes">;
const TEXT_FIELDS: { key: TextKey; label: string; placeholder: string; type?: string; wide?: boolean }[] = [
  { key: "name", label: "Name *", placeholder: "Sunrise Home Health", wide: true },
  { key: "contactName", label: "Main contact", placeholder: "Dana Ortiz, RN" },
  { key: "phone", label: "Phone", placeholder: "(435) 555-0100", type: "tel" },
  { key: "fax", label: "Fax", placeholder: "(435) 555-0101", type: "tel" },
  { key: "email", label: "Email", placeholder: "intake@sunrisehh.com", type: "email" },
  { key: "address", label: "Address", placeholder: "200 E Tabernacle St, St. George, UT", wide: true },
  { key: "website", label: "Website", placeholder: "https://www.sunrisehh.com", type: "url", wide: true },
];

type Props = { open: boolean; onClose: () => void; editing: Partner | null; locationId: Id<"locations">; isCorporate: boolean };

/** Add or edit a care partner's contact details. */
export default function PartnerDialog(props: Props) {
  // Remount per partner so the form starts from its saved values
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open && <PartnerForm key={props.editing?._id ?? "new"} {...props} />}
    </Dialog>
  );
}

function PartnerForm({ onClose, editing, locationId, isCorporate }: Props) {
  const create = useMutation(api.carePartners.create);
  const update = useMutation(api.carePartners.update);
  const [form, setForm] = useState<Form>(editing ? fromPartner(editing) : blank);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Form>(k: K, value: Form[K]) => setForm((f) => ({ ...f, [k]: value }));

  const save = async () => {
    const details = {
      name: form.name, type: form.type,
      contactName: form.contactName || undefined, phone: form.phone || undefined, fax: form.fax || undefined,
      email: form.email || undefined, address: form.address || undefined, website: form.website || undefined, notes: form.notes || undefined,
    };
    const problem = partnerProblem(details);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      if (editing) await update({ id: editing._id, ...details });
      else await create({ ...details, locationId, shared: isCorporate && form.shared });
      toast.success(editing ? "Partner updated" : "Partner added");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the partner"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${editing.name}` : "Add care partner"}</DialogTitle>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2 py-1">
        <div className="space-y-1.5 sm:col-span-2">
          <Label>Type</Label>
          <Select value={form.type} onValueChange={(v) => set("type", v as PartnerType)}>
            <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>{PARTNER_TYPES.map((t) => <SelectItem key={t} value={t}>{PARTNER_TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {TEXT_FIELDS.map((f) => (
          <div key={f.key} className={f.wide ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
            <Label htmlFor={`cp-${f.key}`}>{f.label}</Label>
            <Input id={`cp-${f.key}`} type={f.type ?? "text"} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />
          </div>
        ))}
        {isCorporate && !editing && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2 cursor-pointer">
            <Checkbox checked={form.shared} onCheckedChange={(c) => set("shared", c === true)} />
            Use at every community
          </label>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="cp-notes">Notes</Label>
          <Textarea id="cp-notes" rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Takes referrals by fax. After-hours line: (435) 555-0199" />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
        <Button onClick={save} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : editing ? "Save changes" : "Add partner"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
