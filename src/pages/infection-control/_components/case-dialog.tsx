import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import {
  INFECTION_LABELS, INFECTION_TYPES, ISOLATION_LABELS, ISOLATION_TYPES, validateCase,
  type InfectionType, type IsolationType,
} from "@/convex/infectionControlLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type PersonType = "resident" | "staff";

type Form = {
  personType: PersonType;
  leadId: string;
  staffName: string;
  infectionType: InfectionType;
  onsetDate: string;
  symptoms: string;
  cultureResult: string;
  antibiotic: string;
  antibioticStart: string;
  antibioticEnd: string;
  isolation: boolean;
  isolationType: IsolationType | "";
  physicianNotified: boolean;
  familyNotified: boolean;
  hospitalized: boolean;
  notes: string;
};

function initialForm(existing: Doc<"infection_cases"> | undefined, today: string): Form {
  if (!existing) {
    return {
      personType: "resident", leadId: "", staffName: "", infectionType: "uti", onsetDate: today, symptoms: "",
      cultureResult: "", antibiotic: "", antibioticStart: "", antibioticEnd: "", isolation: false, isolationType: "",
      physicianNotified: false, familyNotified: false, hospitalized: false, notes: "",
    };
  }
  return {
    personType: existing.personType,
    leadId: existing.leadId ?? "",
    staffName: existing.personType === "staff" ? existing.personName : "",
    infectionType: existing.infectionType,
    onsetDate: existing.onsetDate,
    symptoms: existing.symptoms,
    cultureResult: existing.cultureResult ?? "",
    antibiotic: existing.antibiotic ?? "",
    antibioticStart: existing.antibioticStart ?? "",
    antibioticEnd: existing.antibioticEnd ?? "",
    isolation: existing.isolation,
    isolationType: existing.isolationType ?? "",
    physicianNotified: existing.physicianNotified,
    familyNotified: existing.familyNotified,
    hospitalized: existing.hospitalized ?? false,
    notes: existing.notes ?? "",
  };
}

/** Log a new infection case or edit an existing one. */
export default function CaseDialog({
  locationId, existing, onClose,
}: { locationId: Id<"locations">; existing?: Doc<"infection_cases">; onClose: () => void }) {
  const residents = useQuery(api.infectionControl.residentOptions, { locationId });
  const create = useMutation(api.infectionControl.create);
  const update = useMutation(api.infectionControl.update);
  const [today] = useState(todayLocal);
  const [form, setForm] = useState<Form>(() => initialForm(existing, today));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const resident = residents?.find((r) => r._id === form.leadId);
  const personName = existing?.personType === "resident"
    ? existing.personName
    : form.personType === "resident" ? resident?.name ?? "" : form.staffName;
  const shared = {
    infectionType: form.infectionType,
    onsetDate: form.onsetDate,
    symptoms: form.symptoms,
    cultureResult: form.cultureResult || undefined,
    antibiotic: form.antibiotic || undefined,
    antibioticStart: form.antibioticStart || undefined,
    antibioticEnd: form.antibioticEnd || undefined,
    isolation: form.isolation,
    isolationType: form.isolationType || undefined,
    physicianNotified: form.physicianNotified,
    familyNotified: form.familyNotified,
    hospitalized: form.hospitalized,
    notes: form.notes || undefined,
  };
  const problem = validateCase({ ...shared, personName }, today);

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      if (existing) {
        await update({ ...shared, caseId: existing._id, staffName: form.staffName || undefined, today });
        toast.success("Case updated");
      } else {
        await create({
          ...shared, locationId, personType: form.personType, today,
          leadId: form.personType === "resident" ? (form.leadId as Id<"leads">) : undefined,
          staffName: form.personType === "staff" ? form.staffName : undefined,
        });
        toast.success("Infection case logged");
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the case"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit infection case" : "Log an infection"}</DialogTitle>
          <DialogDescription>Record every suspected or confirmed infection, for residents and staff.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!existing && (
            <div className="grid grid-cols-2 gap-2">
              {(["resident", "staff"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => set("personType", p)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-sm font-medium cursor-pointer transition-colors",
                    form.personType === p ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent/50",
                  )}
                >
                  {p === "resident" ? "Resident" : "Staff member"}
                </button>
              ))}
            </div>
          )}

          {existing?.personType === "resident" ? (
            <p className="text-sm"><span className="text-muted-foreground">Resident:</span> <span className="font-medium">{existing.personName}</span></p>
          ) : form.personType === "resident" ? (
            <div className="space-y-1.5">
              <Label>Resident</Label>
              <Select value={form.leadId || undefined} onValueChange={(val) => set("leadId", val)}>
                <SelectTrigger className="w-full cursor-pointer">
                  <SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} />
                </SelectTrigger>
                <SelectContent>
                  {residents?.map((r) => (
                    <SelectItem key={r._id} value={r._id}>{r.name}{r.unitNumber ? ` · Apt ${r.unitNumber}` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {residents?.length === 0 && <p className="text-xs text-muted-foreground">No moved-in residents at this community.</p>}
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="ic-staff">Staff member</Label>
              <Input id="ic-staff" value={form.staffName} onChange={(e) => set("staffName", e.target.value)} placeholder="Jordan Ellis" />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Infection type</Label>
              <Select value={form.infectionType} onValueChange={(val) => set("infectionType", val as InfectionType)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {INFECTION_TYPES.map((t) => <SelectItem key={t} value={t}>{INFECTION_LABELS[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ic-onset">Symptoms started</Label>
              <Input id="ic-onset" type="date" max={today} value={form.onsetDate} onChange={(e) => set("onsetDate", e.target.value)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ic-symptoms">Symptoms</Label>
            <Textarea id="ic-symptoms" rows={2} value={form.symptoms} onChange={(e) => set("symptoms", e.target.value)} placeholder="Fever 100.8 °F, burning on urination, new confusion" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ic-culture">Lab or culture result</Label>
            <Input id="ic-culture" value={form.cultureResult} onChange={(e) => set("cultureResult", e.target.value)} placeholder="E. coli > 100,000 CFU, pending" />
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div className="space-y-1.5">
              <Label htmlFor="ic-abx">Antibiotic</Label>
              <Input id="ic-abx" value={form.antibiotic} onChange={(e) => set("antibiotic", e.target.value)} placeholder="Nitrofurantoin 100 mg twice daily" />
            </div>
            {form.antibiotic.trim() && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ic-abx-start">Started</Label>
                  <Input id="ic-abx-start" type="date" value={form.antibioticStart} onChange={(e) => set("antibioticStart", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ic-abx-end">Ends</Label>
                  <Input id="ic-abx-end" type="date" value={form.antibioticEnd} onChange={(e) => set("antibioticEnd", e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="ic-iso" className="cursor-pointer">On isolation precautions</Label>
              <Switch id="ic-iso" checked={form.isolation} onCheckedChange={(c) => set("isolation", c)} className="cursor-pointer" />
            </div>
            {form.isolation && (
              <Select value={form.isolationType || undefined} onValueChange={(val) => set("isolationType", val as IsolationType)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Type of isolation" /></SelectTrigger>
                <SelectContent>
                  {ISOLATION_TYPES.map((t) => <SelectItem key={t} value={t}>{ISOLATION_LABELS[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {([
              ["physicianNotified", "Physician notified"],
              ["familyNotified", "Family notified"],
              ["hospitalized", "Sent to hospital"],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={form[key]} onCheckedChange={(c) => set(key, c === true)} />
                {label}
              </label>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ic-notes">Notes</Label>
            <Textarea id="ic-notes" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Encouraging fluids, recheck temp every 4 hours" />
          </div>
        </div>

        <DialogFooter className="items-center gap-2">
          {problem && <p className="text-xs text-muted-foreground sm:mr-auto">{problem}</p>}
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!!problem || busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
