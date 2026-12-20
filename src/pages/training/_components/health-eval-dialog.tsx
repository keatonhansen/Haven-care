import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

// Matches the Utah DHHS sample Employee Health Evaluation
const ALLERGIES = ["Latex or vinyl", "Chemicals / household products", "Soaps / personal care products", "Foods", "Pollens / dusts", "Clothing / gloves"];
const DISEASES = ["Rubeola (measles)", "Rubella (German measles)", "Mumps", "Hepatitis B", "Chicken pox", "Tetanus / diphtheria", "Polio", "Pneumococcal", "Tuberculosis"];

type Immunization = { disease: string; hadDisease: boolean; vaccinated: boolean; date?: string };

export default function HealthEvalDialog({ userId, staffName, existing, onClose }: {
  userId: Id<"users">; staffName: string; existing: Doc<"employee_health_evals"> | null; onClose: () => void;
}) {
  const save = useMutation(api.training.saveHealthEval);
  const [completedDate, setCompletedDate] = useState(existing?.completedDate ?? todayLocal());
  const [allergies, setAllergies] = useState<Set<string>>(new Set(existing?.allergies ?? []));
  const [imm, setImm] = useState<Immunization[]>(
    DISEASES.map((d) => existing?.immunizations.find((i) => i.disease === d) ?? { disease: d, hadDisease: false, vaccinated: false }),
  );
  const [tbPositiveDate, setTbPositiveDate] = useState(existing?.tbPositiveDate ?? "");
  const [xrayDate, setXrayDate] = useState(existing?.chestXrayDate ?? "");
  const [xrayResult, setXrayResult] = useState(existing?.chestXrayResult ?? "");
  const [restrictions, setRestrictions] = useState(existing?.restrictions ?? "");
  const [fit, setFit] = useState(existing?.fitForDuty ?? true);
  const [signature, setSignature] = useState(existing?.employeeSignature ?? "");
  const [busy, setBusy] = useState(false);

  const patchImm = (i: number, p: Partial<Immunization>) => setImm((list) => list.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const submit = async () => {
    if (signature.trim().length < 3) return toast.error("The employee types their full name to sign");
    setBusy(true);
    try {
      await save({
        userId, completedDate, allergies: [...allergies],
        immunizations: imm.map((i) => ({ ...i, date: i.date || undefined })),
        tbPositiveDate: tbPositiveDate || undefined, chestXrayDate: xrayDate || undefined, chestXrayResult: xrayResult || undefined,
        restrictions: restrictions || undefined, fitForDuty: fit, employeeSignature: signature,
      });
      toast.success("Health evaluation saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the health evaluation"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Employee health evaluation</DialogTitle>
          <DialogDescription>{staffName}. Kept confidential and only visible to the employee and their managers.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5">
          <div className="space-y-1.5 max-w-xs">
            <Label htmlFor="h-date">Date completed</Label>
            <Input id="h-date" type="date" value={completedDate} max={todayLocal()} onChange={(e) => setCompletedDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Allergies</Label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGIES.map((a) => (
                <button key={a} type="button" aria-pressed={allergies.has(a)}
                  onClick={() => setAllergies((s) => { const n = new Set(s); if (n.has(a)) n.delete(a); else n.add(a); return n; })}
                  className={cn("rounded-full border px-3 py-1.5 text-xs cursor-pointer", allergies.has(a) ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted")}>
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Diseases, vaccines and titers</Label>
            <div className="rounded-lg border divide-y">
              <div className="hidden sm:grid grid-cols-[1fr_70px_70px_140px] gap-2 px-3 py-2 text-xs text-muted-foreground">
                <span>Disease</span><span>Had it</span><span>Vaccine</span><span>Date</span>
              </div>
              {imm.map((i, idx) => (
                <div key={i.disease} className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_70px_70px_140px] items-center gap-2 px-3 py-2 text-sm">
                  <span className="col-span-3 sm:col-span-1">{i.disease}</span>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer"><Checkbox checked={i.hadDisease} onCheckedChange={(v) => patchImm(idx, { hadDisease: v === true })} /><span className="sm:hidden">Had it</span></label>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer"><Checkbox checked={i.vaccinated} onCheckedChange={(v) => patchImm(idx, { vaccinated: v === true })} /><span className="sm:hidden">Vaccine</span></label>
                  <Input type="date" className="h-8 text-xs col-span-3 sm:col-span-1" value={i.date ?? ""} onChange={(e) => patchImm(idx, { date: e.target.value })} aria-label={`${i.disease} date`} />
                </div>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="h-tb">Positive TB test date</Label>
              <Input id="h-tb" type="date" value={tbPositiveDate} onChange={(e) => setTbPositiveDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-xray">Last chest X-ray</Label>
              <Input id="h-xray" type="date" value={xrayDate} onChange={(e) => setXrayDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-xres">X-ray result</Label>
              <Input id="h-xres" value={xrayResult} onChange={(e) => setXrayResult(e.target.value)} placeholder="Clear" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="h-restr">Conditions that may limit assigned duties</Label>
            <Textarea id="h-restr" rows={2} value={restrictions} onChange={(e) => setRestrictions(e.target.value)} placeholder="None" />
          </div>
          <label className="flex items-start justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-sm cursor-pointer">
            <span>I certify that I am free of any physical, mental, or emotional condition that would be detrimental to the well-being of those in my care.</span>
            <Switch checked={fit} onCheckedChange={setFit} />
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="h-sig">Employee signature (type full name)</Label>
            <Input id="h-sig" value={signature} onChange={(e) => setSignature(e.target.value)} placeholder={staffName} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
