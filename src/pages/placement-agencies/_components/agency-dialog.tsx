import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { agencyProblem, FEE_TYPE_LABELS, FEE_TYPES, type FeeType } from "@/convex/placementAgenciesLogic.ts";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type Agency = NonNullable<FunctionReturnType<typeof api.placementAgencies.list>>["agencies"][number];

type Form = {
  name: string; contactName: string; phone: string; email: string; website: string;
  feeType: FeeType; feePercent: string; feeFlat: string; paymentTerms: string; contractOnFile: boolean; notes: string; shared: boolean;
};

const blank: Form = {
  name: "", contactName: "", phone: "", email: "", website: "", feeType: "percent_of_rent",
  feePercent: "100", feeFlat: "", paymentTerms: "", contractOnFile: false, notes: "", shared: false,
};

const fromAgency = (a: Agency): Form => ({
  name: a.name, contactName: a.contactName ?? "", phone: a.phone ?? "", email: a.email ?? "", website: a.website ?? "",
  feeType: a.feeType, feePercent: a.feePercent != null ? String(a.feePercent) : "",
  feeFlat: a.feeFlatCents != null ? String(a.feeFlatCents / 100) : "", paymentTerms: a.paymentTerms ?? "",
  contractOnFile: a.contractOnFile, notes: a.notes ?? "", shared: a.shared,
});

type Props = {
  open: boolean;
  onClose: () => void;
  editing: Agency | null;
  locationId: Id<"locations">;
  isCorporate: boolean;
};

/** Add or edit an agency's contact details and fee terms. */
export default function AgencyDialog(props: Props) {
  // Remount per agency so the form starts from its saved values
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      {props.open && <AgencyForm key={props.editing?._id ?? "new"} {...props} />}
    </Dialog>
  );
}

function AgencyForm({ onClose, editing, locationId, isCorporate }: Props) {
  const create = useMutation(api.placementAgencies.create);
  const update = useMutation(api.placementAgencies.update);
  const [form, setForm] = useState<Form>(editing ? fromAgency(editing) : blank);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Form>(k: K, value: Form[K]) => setForm((f) => ({ ...f, [k]: value }));

  const details = {
    name: form.name,
    contactName: form.contactName || undefined,
    phone: form.phone || undefined,
    email: form.email || undefined,
    website: form.website || undefined,
    feeType: form.feeType,
    feePercent: form.feeType === "percent_of_rent" ? Number(form.feePercent) : undefined,
    feeFlatCents: form.feeType === "flat" ? Math.round(Number(form.feeFlat) * 100) : undefined,
    paymentTerms: form.paymentTerms || undefined,
    contractOnFile: form.contractOnFile,
    notes: form.notes || undefined,
  };

  const save = async () => {
    const problem = agencyProblem(details);
    if (problem) return toast.error(problem);
    setSaving(true);
    try {
      if (editing) await update({ id: editing._id, ...details });
      else await create({ ...details, locationId, shared: isCorporate && form.shared });
      toast.success(editing ? "Agency updated" : "Agency added");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the agency"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${editing.name}` : "Add placement agency"}</DialogTitle>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2 py-1">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ag-name">Agency name *</Label>
          <Input id="ag-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="A Place for Mom" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ag-contact">Main contact</Label>
          <Input id="ag-contact" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} placeholder="Jordan Lee" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ag-phone">Phone</Label>
          <Input id="ag-phone" type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="(801) 555-0134" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ag-email">Email</Label>
          <Input id="ag-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="jordan@agency.com" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ag-web">Website</Label>
          <Input id="ag-web" type="url" value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="https://www.aplaceformom.com" />
        </div>

        <p className="sm:col-span-2 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fee terms</p>
        <div className="space-y-1.5">
          <Label>Fee type</Label>
          <Select value={form.feeType} onValueChange={(v) => set("feeType", v as FeeType)}>
            <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>{FEE_TYPES.map((t) => <SelectItem key={t} value={t}>{FEE_TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {form.feeType === "percent_of_rent" && (
          <div className="space-y-1.5">
            <Label htmlFor="ag-pct">Percent of first month</Label>
            <Input id="ag-pct" type="number" min={1} max={300} inputMode="decimal" value={form.feePercent} onChange={(e) => set("feePercent", e.target.value)} placeholder="100" />
          </div>
        )}
        {form.feeType === "flat" && (
          <div className="space-y-1.5">
            <Label htmlFor="ag-flat">Fee per move-in ($)</Label>
            <Input id="ag-flat" type="number" min={1} step="0.01" inputMode="decimal" value={form.feeFlat} onChange={(e) => set("feeFlat", e.target.value)} placeholder="3500" />
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ag-terms">Payment terms</Label>
          <Input id="ag-terms" value={form.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} placeholder="Due 30 days after move-in; refundable if resident leaves within 60 days" />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2 cursor-pointer">
          <Checkbox checked={form.contractOnFile} onCheckedChange={(c) => set("contractOnFile", c === true)} />
          Signed agreement on file
        </label>
        {isCorporate && !editing && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2 cursor-pointer">
            <Checkbox checked={form.shared} onCheckedChange={(c) => set("shared", c === true)} />
            Use at every community (company-wide agreement)
          </label>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="ag-notes">Notes</Label>
          <Textarea id="ag-notes" rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Covers Salt Lake and Utah counties" />
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
        <Button onClick={save} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : editing ? "Save changes" : "Add agency"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
