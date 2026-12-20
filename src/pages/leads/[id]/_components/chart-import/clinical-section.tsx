import { Activity, FileText, Pill, ShieldCheck } from "lucide-react";
import { MED_ROUTES, TIME_WINDOWS, type Extraction } from "@/convex/chartImportLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import type { ClinicalPicks, MedDraft } from "../../_lib/import-picks.ts";

const TW_LABEL: Record<string, string> = { morning: "Morning", noon: "Noon", evening: "Evening", bedtime: "Bedtime" };
const VITAL_LABELS: [keyof Extraction["vitals"][number], string, string][] = [
  ["weight", "Weight", "lb"], ["systolic", "BP", ""], ["pulse", "Pulse", ""], ["oxygenSat", "O2", "%"],
  ["glucose", "Glucose", ""], ["temperature", "Temp", "°F"],
];

function vitalText(v: Extraction["vitals"][number]): string {
  return VITAL_LABELS.flatMap(([k, label, unit]) => {
    if (k === "systolic") return v.systolic ? [`BP ${v.systolic}/${v.diastolic ?? "?"}`] : [];
    const n = v[k];
    return typeof n === "number" ? [`${label} ${n}${unit}`] : [];
  }).join(" · ");
}

function SectionTitle({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Icon className="w-3.5 h-3.5" />{children}</h4>;
}

function MedRow({ med, onChange }: { med: MedDraft; onChange: (m: MedDraft) => void }) {
  const set = (patch: Partial<MedDraft>) => onChange({ ...med, ...patch });
  const toggleWindow = (w: string) =>
    set({ timeWindows: med.timeWindows.includes(w) ? med.timeWindows.filter((x) => x !== w) : [...med.timeWindows, w] });
  return (
    <div className={cn("px-3 py-2.5 space-y-2", !med.checked && "opacity-60")}>
      <div className="flex items-start gap-2">
        <Checkbox checked={med.checked} onCheckedChange={(c) => set({ checked: c === true })} aria-label={`Add ${med.name}`} className="mt-1 cursor-pointer" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium break-words">{med.name}</p>
          <div className="flex flex-wrap gap-1 pt-0.5">
            {med.onEmar && <Badge variant="secondary" className="text-[10px]">Already on the eMAR</Badge>}
            {med.prescriber && <span className="text-[11px] text-muted-foreground">Prescriber: {med.prescriber}</span>}
          </div>
        </div>
      </div>
      {med.checked && (
        <div className="pl-6 grid gap-2 sm:grid-cols-[1fr_1.4fr_8rem]">
          <Input value={med.dose} onChange={(e) => set({ dose: e.target.value })} placeholder="Dose, e.g. 10 mg" className="h-8 text-sm" aria-label="Dose" />
          <Input value={med.frequency} onChange={(e) => set({ frequency: e.target.value })} placeholder="How often, e.g. twice daily" className="h-8 text-sm" aria-label="Frequency" />
          <Select value={med.route} onValueChange={(r) => set({ route: r as MedDraft["route"] })}>
            <SelectTrigger className="h-8 text-sm capitalize"><SelectValue /></SelectTrigger>
            <SelectContent>{MED_ROUTES.map((r) => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}</SelectContent>
          </Select>
          <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => set({ type: med.type === "prn" ? "scheduled" : "prn", timeWindows: med.type === "prn" ? ["morning"] : [] })}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs cursor-pointer", med.type === "prn" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")}
            >
              As needed (PRN)
            </button>
            {med.type === "scheduled" && TIME_WINDOWS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => toggleWindow(w)}
                className={cn("rounded-full border px-2.5 py-0.5 text-xs cursor-pointer", med.timeWindows.includes(w) ? "bg-primary text-primary-foreground border-primary" : "hover:bg-accent")}
              >
                {TW_LABEL[w]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Medications, vitals and the clinical summary found in a document, each chosen on purpose before charting. */
export default function ClinicalSection({
  ex, picks, onChange, canChart, needsCosign,
}: {
  ex: Extraction;
  picks: ClinicalPicks;
  onChange: (p: ClinicalPicks) => void;
  canChart: boolean;
  needsCosign: boolean;
}) {
  if (ex.medications.length === 0 && ex.vitals.length === 0 && !ex.clinicalSummary) return null;
  if (!canChart) {
    return (
      <section className="rounded-lg bg-muted/50 px-3 py-3 text-sm text-muted-foreground">
        This document also lists {[ex.medications.length && `${ex.medications.length} medication${ex.medications.length === 1 ? "" : "s"}`, ex.vitals.length && "vitals", ex.clinicalSummary && "a clinical summary"].filter(Boolean).join(", ")}. A nurse or med tech can chart those.
      </section>
    );
  }
  const anyMedChecked = picks.meds.some((m) => m.checked);
  const setMed = (i: number, m: MedDraft) => onChange({ ...picks, meds: picks.meds.map((x, j) => (j === i ? m : x)) });
  const toggleVital = (i: number, on: boolean) => {
    const next = new Set(picks.vitals);
    if (on) next.add(i); else next.delete(i);
    onChange({ ...picks, vitals: next });
  };

  return (
    <div className="space-y-4">
      {picks.meds.length > 0 && (
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionTitle icon={Pill}>Medications</SectionTitle>
            <Badge variant="secondary" className="text-[10px]">{ex.hasPhysicianSignature ? "Physician signature seen on document" : "No physician signature seen"}</Badge>
          </div>
          <div className="rounded-lg border divide-y">
            {picks.meds.map((m, i) => <MedRow key={i} med={m} onChange={(next) => setMed(i, next)} />)}
          </div>
          {anyMedChecked && (
            <label className={cn(
              "flex items-start gap-3 rounded-lg border p-3 cursor-pointer",
              picks.signedOrder ? "border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/30" : "border-amber-500/50 bg-amber-50 dark:bg-amber-950/30",
            )}>
              <Checkbox checked={picks.signedOrder} onCheckedChange={(c) => onChange({ ...picks, signedOrder: c === true })} className="mt-0.5 cursor-pointer" />
              <span className="space-y-0.5">
                <span className="flex items-center gap-1.5 text-sm font-medium"><ShieldCheck className="w-4 h-4" />I confirmed a signed physician order for these medications</span>
                <span className="block text-xs text-muted-foreground">
                  Medications stay off the eMAR until this is checked.
                  {needsCosign ? " Once added, each one goes to the nurse co-sign queue and must be signed within 72 hours." : " Your entry counts as the nurse signature."}
                </span>
              </span>
            </label>
          )}
        </section>
      )}

      {ex.vitals.length > 0 && (
        <section className="space-y-1.5">
          <SectionTitle icon={Activity}>Vitals and weight</SectionTitle>
          <div className="rounded-lg border divide-y">
            {ex.vitals.map((v, i) => (
              <label key={i} className="flex items-center gap-3 px-3 py-2 cursor-pointer">
                <Checkbox checked={picks.vitals.has(i)} onCheckedChange={(c) => toggleVital(i, c === true)} className="cursor-pointer" />
                <span className="text-sm flex-1 min-w-0 break-words">{vitalText(v)}</span>
                <span className="text-xs text-muted-foreground shrink-0">{v.date ?? ex.documentDate ?? "Today"}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {ex.clinicalSummary && (
        <section className="space-y-1.5">
          <SectionTitle icon={FileText}>Clinical note</SectionTitle>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={picks.noteOn} onCheckedChange={(c) => onChange({ ...picks, noteOn: c === true })} className="cursor-pointer" />
            Save as a clinical note linked to this document
          </label>
          {picks.noteOn && <Textarea rows={5} value={picks.note} onChange={(e) => onChange({ ...picks, note: e.target.value })} className="text-sm" />}
        </section>
      )}
    </div>
  );
}
