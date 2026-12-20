import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { AlertTriangle, FileDown, PenLine, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { MAX_PLAN_ITEMS, changedItems, planMissing, type PlanItem } from "@/convex/servicePlanLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { fmtDay } from "../../_lib/due-styles.ts";
import { printServicePlan } from "../../_lib/service-plan-print.ts";
import { runPdf } from "@/lib/pdf.ts";

const newKey = () => Math.random().toString(36).slice(2, 10);
const blankItem = (): PlanItem => ({ key: newKey(), service: "", provider: "", method: "", frequency: "" });

const FIELDS = [
  { field: "service", label: "Service", placeholder: "Bathing assistance" },
  { field: "provider", label: "Who provides it", placeholder: "Caregiver (CNA)" },
  { field: "method", label: "How", placeholder: "Standby assist in walk-in shower" },
  { field: "frequency", label: "How often", placeholder: "Tuesday and Friday mornings" },
] as const;

function ItemCard({ item, prior, changed, locked, onChange, onRemove }: {
  item: PlanItem; prior: PlanItem | undefined; changed: boolean; locked: boolean;
  onChange: (i: PlanItem) => void; onRemove: () => void;
}) {
  const stopped = !!item.discontinued;
  return (
    <div className={cn("rounded-xl border p-3 space-y-3", stopped && "bg-muted/40", changed && !locked && "border-amber-300 dark:border-amber-800")}>
      <div className="flex items-center gap-2">
        {stopped ? <Badge variant="secondary">Stopped</Badge> : !prior ? <Badge variant="secondary">New</Badge> : changed ? <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">Changed</Badge> : null}
        <div className="flex-1" />
        {!locked && (prior ? (
          <Button variant="ghost" size="sm" className="cursor-pointer" onClick={() => onChange(stopped ? { ...prior, changeReason: undefined } : { ...item, discontinued: true })}>
            {stopped ? <><RotateCcw className="w-3.5 h-3.5" />Restore</> : <><X className="w-3.5 h-3.5" />Stop service</>}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="text-destructive cursor-pointer" onClick={onRemove}><Trash2 className="w-3.5 h-3.5" />Remove</Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.field} className="space-y-1">
            <Label htmlFor={`${item.key}-${f.field}`} className="text-xs">{f.label}</Label>
            <Input id={`${item.key}-${f.field}`} value={item[f.field]} placeholder={f.placeholder} disabled={locked || stopped}
              onChange={(e) => onChange({ ...item, [f.field]: e.target.value })} />
          </div>
        ))}
      </div>
      {(changed || item.changeReason) && (
        <div className="space-y-1">
          <Label htmlFor={`${item.key}-reason`} className="text-xs">Reason for change</Label>
          <Textarea id={`${item.key}-reason`} rows={2} disabled={locked} value={item.changeReason ?? ""}
            placeholder={stopped ? "e.g. Resident now showers independently" : "e.g. Fall on 10/20; now needs standby assist"}
            onChange={(e) => onChange({ ...item, changeReason: e.target.value })} />
        </div>
      )}
    </div>
  );
}

export default function PlanEditor({ plan, previous, residentName, canPlan, defaultName, onClose }: {
  plan: Doc<"service_plans">; previous: PlanItem[] | null; residentName: string; canPlan: boolean; defaultName: string; onClose: () => void;
}) {
  const logAccess = useRecordAccessLog();
  const save = useMutation(api.servicePlans.savePlan);
  const sign = useMutation(api.servicePlans.signPlan);
  const remove = useMutation(api.servicePlans.removePlanDraft);
  const [items, setItemsState] = useState<PlanItem[]>(plan.items);
  const [planDate, setPlanDate] = useState(plan.planDate);
  const [dirty, setDirty] = useState(false);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState<"save" | "sign" | "delete" | null>(null);
  const signed = plan.status === "signed";
  const locked = signed || !canPlan;
  const prior = new Map((previous ?? []).map((i) => [i.key, i]));
  const changedKeys = new Set(changedItems(previous, items).map((i) => i.key));
  const missing = planMissing(previous, items);

  const setItems = (next: PlanItem[]) => { setItemsState(next); setDirty(true); };

  const run = async (kind: "save" | "sign" | "delete", fn: () => Promise<void>) => {
    setBusy(kind);
    try { await fn(); } catch (err) { toast.error(errorText(err, "Couldn't save the service plan")); } finally { setBusy(null); }
  };
  const persist = async () => { await save({ id: plan._id, planDate, items }); setDirty(false); };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto space-y-4">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>Service plan</DialogTitle>
            <Badge variant={signed ? "default" : "secondary"}>{signed ? "Signed" : "Draft"}</Badge>
          </div>
          <DialogDescription>
            {residentName} · {previous ? "Revision: give a reason for every new, changed or stopped service" : "Initial plan"} · R432-270-13
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 max-w-48">
          <Label htmlFor="plan-date">Date plan developed</Label>
          <Input id="plan-date" type="date" value={planDate} disabled={locked} onChange={(e) => { setPlanDate(e.target.value); setDirty(true); }} />
        </div>

        <div className="space-y-3">
          {items.length === 0 && <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No services yet.</p>}
          {items.map((item, idx) => (
            <ItemCard key={item.key} item={item} prior={prior.get(item.key)} changed={changedKeys.has(item.key)} locked={locked}
              onChange={(next) => setItems(items.map((i, j) => (j === idx ? next : i)))}
              onRemove={() => setItems(items.filter((_, j) => j !== idx))} />
          ))}
          {!locked && (
            <Button variant="secondary" size="sm" disabled={items.length >= MAX_PLAN_ITEMS} onClick={() => setItems([...items, blankItem()])} className="cursor-pointer">
              <Plus className="w-4 h-4" />Add service
            </Button>
          )}
        </div>

        {signed ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">
            Signed by service coordinator {plan.coordinatorName} on {plan.signedAt ? new Date(plan.signedAt).toLocaleString() : ""}
          </p>
        ) : canPlan ? (
          <section className="space-y-3 rounded-xl border-2 border-primary/30 bg-accent/30 p-4">
            <h3 className="text-sm font-semibold">Service coordinator signature</h3>
            {missing.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="w-3.5 h-3.5" />Complete before signing</p>
                <ul className="mt-1 list-disc pl-5 space-y-0.5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="space-y-1.5 flex-1">
                <Label htmlFor="coord">Full name</Label>
                <Input id="coord" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" />
              </div>
              <Button disabled={missing.length > 0 || !name.trim() || !!busy || !planDate} className="cursor-pointer"
                onClick={() => run("sign", async () => {
                  if (dirty) await persist();
                  const { nextDue } = await sign({ id: plan._id, coordinatorName: name });
                  toast.success(`Service plan signed. Next review ${fmtDay(nextDue)}`);
                  onClose();
                })}>
                {busy === "sign" ? <Spinner /> : <PenLine className="w-4 h-4" />}Sign plan
              </Button>
            </div>
          </section>
        ) : null}

        <div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center gap-2 border-t bg-background px-6 py-3">
          {!signed && canPlan && (
            <Button variant="ghost" size="sm" disabled={!!busy} className="text-destructive cursor-pointer"
              onClick={() => run("delete", async () => { await remove({ id: plan._id }); toast.success("Draft deleted"); onClose(); })}>
              <Trash2 className="w-4 h-4" />Delete draft
            </Button>
          )}
          <Button variant="ghost" size="sm" className="cursor-pointer" onClick={() => { logAccess({ kind: "print", leadId: plan.leadId, what: "Service plan (PDF)" }); void runPdf(() => printServicePlan({ ...plan, planDate, items }, residentName)); }}>
            <FileDown className="w-4 h-4" />Print
          </Button>
          <div className="flex-1" />
          <Button variant="secondary" onClick={onClose} className="cursor-pointer">Close</Button>
          {!locked && (
            <Button disabled={!dirty || !!busy} className="cursor-pointer" onClick={() => run("save", async () => { await persist(); toast.success("Draft saved"); })}>
              {busy === "save" && <Spinner />}Save draft
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
