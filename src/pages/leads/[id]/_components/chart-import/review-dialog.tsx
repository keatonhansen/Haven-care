import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { ExternalLink, AlertTriangle } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import { DIRECTIVES, displayValue, type DiffRow, type ProfileKey } from "@/convex/chartImportLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ClinicalSection from "./clinical-section.tsx";
import { clinicalCount, initialPicks, type ClinicalPicks } from "../../_lib/import-picks.ts";
import { useAllergyOverride } from "@/components/allergy-override.tsx";

export type ImportRow = NonNullable<FunctionReturnType<typeof api.chartImports.listForResident>>[number];

const STATUS_STYLE: Record<DiffRow["status"], string> = {
  new: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  different: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  same: "bg-muted text-muted-foreground",
};
const STATUS_LABEL: Record<DiffRow["status"], string> = { new: "New", different: "Different", same: "Matches" };

function ValueEditor({ row, value, onChange }: { row: DiffRow; value: string; onChange: (v: string) => void }) {
  if (row.key === "advanceDirective") {
    return (
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
        <SelectContent>
          {Object.entries(DIRECTIVES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
        </SelectContent>
      </Select>
    );
  }
  if (row.long || value.length > 70) return <Textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} className="text-sm" />;
  return <Input type={row.key === "dateOfBirth" ? "date" : "text"} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 text-sm" />;
}

/** Side-by-side review: what the chart has now vs what the document says. Staff check what to apply. */
export default function ReviewDialog({ row, residentName, onClose }: { row: ImportRow; residentName: string; onClose: () => void }) {
  const apply = useMutation(api.chartImports.apply);
  const allergy = useAllergyOverride();
  const dismiss = useMutation(api.chartImports.dismiss);
  const ex = row.extracted;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(row.diff.map((d) => [d.key, d.found])));
  // New values are pre-checked; changes to existing values must be chosen on purpose
  const [checked, setChecked] = useState<Set<ProfileKey>>(() => new Set(row.diff.filter((d) => d.status === "new").map((d) => d.key)));
  const [busy, setBusy] = useState(false);
  const [clinicalPicks, setClinicalPicks] = useState<ClinicalPicks>(() =>
    initialPicks(row.canChartClinical ? ex : null, row.activeMedNames));
  const total = checked.size + clinicalCount(clinicalPicks);

  const groups = useMemo(() => {
    const map = new Map<string, DiffRow[]>();
    for (const d of row.diff) map.set(d.group, [...(map.get(d.group) ?? []), d]);
    return [...map.entries()];
  }, [row.diff]);
  const actionable = row.diff.filter((d) => d.status !== "same");
  const nameMismatch = !!ex?.residentName && !sameName(ex.residentName, residentName);

  const toggle = (key: ProfileKey, on: boolean) => setChecked((s) => {
    const next = new Set(s);
    if (on) next.add(key); else next.delete(key);
    return next;
  });

  const save = async () => {
    const meds = clinicalPicks.meds.filter((m) => m.checked);
    if (meds.length && !clinicalPicks.signedOrder) {
      toast.error("Confirm there is a signed physician order before adding medications");
      return;
    }
    setBusy(true);
    try {
      const picked = Object.fromEntries([...checked].map((k) => [k, values[k] ?? ""]));
      let n = 0;
      const args = {
        id: row._id,
        values: picked,
        meds: meds.map(({ checked: _c, onEmar: _o, ...m }) => m),
        signedOrderConfirmed: meds.length ? clinicalPicks.signedOrder : undefined,
        vitalIndexes: [...clinicalPicks.vitals],
        note: clinicalPicks.noteOn ? clinicalPicks.note : undefined,
      };
      // One reason covers every checked medication that matches an allergy
      await allergy.guard(
        async (allergyOverrideReason) => { n = await apply({ ...args, allergyOverrideReason }); },
        () => { toast.success(`${n} item${n === 1 ? "" : "s"} added to the chart`); onClose(); },
      );
    } catch (err) {
      toast.error(errorText(err, "Couldn't update the chart"));
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    setBusy(true);
    try {
      await dismiss({ id: row._id });
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't dismiss"));
      setBusy(false);
    }
  };

  return (
    <>
    {allergy.dialog}
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col gap-0 p-0">
        <DialogHeader className="p-6 pb-3">
          <DialogTitle>Review before charting</DialogTitle>
          <DialogDescription>
            {ex?.documentKind ?? "Document"}{ex?.documentDate ? ` dated ${ex.documentDate}` : ""} · {row.fileName}
            {row.fileUrl && <a href={row.fileUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-primary hover:underline">Open<ExternalLink className="w-3 h-3" /></a>}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 space-y-4 pb-4">
          {nameMismatch && (
            <div className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-destructive" />
              <p>This document is for <strong>{ex?.residentName}</strong>, not {residentName}. Make sure it belongs to this resident before charting anything.</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Check each value against the document. New values are checked for you; values that differ from the chart are left unchecked until you choose them. You can correct any value before applying.
          </p>

          {groups.length === 0 && <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">No chart fields found in this document.</p>}
          {groups.map(([group, rows]) => (
            <section key={group} className="space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h4>
              <div className="rounded-lg border divide-y">
                {rows.map((d) => {
                  const on = checked.has(d.key);
                  return (
                    <div key={d.key} className={cn("grid gap-2 px-3 py-2.5 sm:grid-cols-[1.25rem_9rem_1fr_1fr] sm:items-start", d.status === "same" && "opacity-60")}>
                      <Checkbox
                        checked={on}
                        disabled={d.status === "same"}
                        onCheckedChange={(c) => toggle(d.key, c === true)}
                        aria-label={`Apply ${d.label}`}
                        className="mt-1 cursor-pointer"
                      />
                      <div className="flex sm:flex-col gap-2 sm:gap-1 items-center sm:items-start">
                        <p className="text-sm font-medium">{d.label}</p>
                        <Badge className={STATUS_STYLE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground">In chart now</p>
                        <p className={cn("text-sm break-words", !d.current && "text-muted-foreground", on && d.current && "line-through text-muted-foreground")}>
                          {d.current ? displayValue(d.key, d.current) : "Empty"}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground">From document</p>
                        {on ? (
                          <ValueEditor row={d} value={values[d.key] ?? ""} onChange={(val) => setValues((s) => ({ ...s, [d.key]: val }))} />
                        ) : (
                          <p className="text-sm break-words">{displayValue(d.key, values[d.key] ?? d.found)}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {ex && (
            <ClinicalSection ex={ex} picks={clinicalPicks} onChange={setClinicalPicks} canChart={row.canChartClinical} needsCosign={row.needsCosign} />
          )}
        </div>

        <DialogFooter className="border-t p-4 gap-2 sm:justify-between">
          <Button variant="ghost" onClick={discard} disabled={busy} className="cursor-pointer">Dismiss document</Button>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={onClose} disabled={busy} className="cursor-pointer">Later</Button>
            <Button onClick={save} disabled={busy || total === 0} className="cursor-pointer">
              {busy && <Spinner />}Apply {total} to chart
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}

function sameName(a: string, b: string) {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1);
  const bw = new Set(words(b));
  // "Carlson, Lorraine M" vs "Lorraine Carlson": the last name must appear
  const last = words(b).at(-1);
  return !!last && words(a).includes(last) && words(a).some((w) => bw.has(w) && w !== last);
}
