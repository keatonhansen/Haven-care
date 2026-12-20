import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { format, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import {
  Pill,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  XCircle,
  PauseCircle,
  Clock,
  ToggleLeft,
  ToggleRight,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { errorMessage } from "@/lib/physician-orders.ts";
import MedReviewCard from "./med-oversight/med-review-card.tsx";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { useAllergyOverride } from "@/components/allergy-override.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Lead = Doc<"leads">;

const ROUTES = ["oral", "topical", "injection", "inhaled", "other"] as const;
const TIME_WINDOWS = ["morning", "noon", "evening", "bedtime"] as const;
const TW_LABELS: Record<string, string> = {
  morning: "Morning", noon: "Noon", evening: "Evening", bedtime: "Bedtime", prn: "PRN",
};

type MedForm = {
  name: string;
  dose: string;
  route: "oral" | "topical" | "injection" | "inhaled" | "other";
  frequency: string;
  type: "scheduled" | "prn";
  timeWindows: string[];
  instructions: string;
  prescriber: string;
  startDate: string;
  endDate: string;
};

const defaultForm = (): MedForm => ({
  name: "",
  dose: "",
  route: "oral",
  frequency: "Daily",
  type: "scheduled",
  timeWindows: ["morning"],
  instructions: "",
  prescriber: "",
  startDate: "",
  endDate: "",
});

// ─── Med Form Dialog ──────────────────────────────────────────────────────────

function MedFormDialog({
  leadId,
  existing,
  onClose,
}: {
  leadId: Id<"leads">;
  existing?: Doc<"medications">;
  onClose: () => void;
}) {
  const [form, setForm] = useState<MedForm>(
    existing
      ? {
          name: existing.name,
          dose: existing.dose,
          route: existing.route,
          frequency: existing.frequency,
          type: existing.type,
          timeWindows: existing.timeWindows,
          instructions: existing.instructions ?? "",
          prescriber: existing.prescriber ?? "",
          startDate: existing.startDate ?? "",
          endDate: existing.endDate ?? "",
        }
      : defaultForm(),
  );
  const [saving, setSaving] = useState(false);

  const add = useMutation(api.medications.addMedication);
  const update = useMutation(api.medications.updateMedication);
  const allergy = useAllergyOverride();

  const toggleWindow = (tw: string) => {
    setForm((f) => ({
      ...f,
      timeWindows: f.timeWindows.includes(tw)
        ? f.timeWindows.filter((w) => w !== tw)
        : [...f.timeWindows, tw],
    }));
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.dose.trim()) {
      toast.error("Name and dose are required");
      return;
    }
    if (form.type === "scheduled" && form.timeWindows.length === 0) {
      toast.error("Select at least one time window");
      return;
    }
    setSaving(true);
    try {
      const common = {
        ...form,
        instructions: form.instructions || undefined,
        prescriber: form.prescriber || undefined,
        startDate: form.startDate || undefined,
        endDate: form.endDate || undefined,
      };
      await allergy.guard(
        async (allergyOverrideReason) => {
          if (existing) await update({ id: existing._id, ...common, allergyOverrideReason });
          else await add({ leadId, ...common, allergyOverrideReason });
        },
        () => {
          toast.success(existing ? "Medication updated" : "Medication added");
          onClose();
        },
      );
    } catch (err) {
      toast.error(errorText(err, "Failed to save medication"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    {allergy.dialog}
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit Medication" : "Add Medication"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label>Medication Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Lisinopril"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Dose *</Label>
              <Input
                value={form.dose}
                onChange={(e) => setForm((f) => ({ ...f, dose: e.target.value }))}
                placeholder="e.g. 10mg"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Route</Label>
              <Select value={form.route} onValueChange={(v) => setForm((f) => ({ ...f, route: v as MedForm["route"] }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROUTES.map((r) => (
                    <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Frequency</Label>
              <Input
                value={form.frequency}
                onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))}
                placeholder="e.g. Daily, BID, PRN"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v as "scheduled" | "prn", timeWindows: v === "prn" ? [] : f.timeWindows }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="scheduled">Scheduled</SelectItem>
                  <SelectItem value="prn">PRN (as needed)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.type === "scheduled" && (
            <div className="space-y-1.5">
              <Label>Time Windows *</Label>
              <div className="flex gap-2 flex-wrap">
                {TIME_WINDOWS.map((tw) => (
                  <button
                    key={tw}
                    type="button"
                    onClick={() => toggleWindow(tw)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all cursor-pointer",
                      form.timeWindows.includes(tw)
                        ? "bg-primary text-primary-foreground border-transparent"
                        : "border-border hover:bg-accent",
                    )}
                  >
                    {TW_LABELS[tw]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Prescriber</Label>
            <Input
              value={form.prescriber}
              onChange={(e) => setForm((f) => ({ ...f, prescriber: e.target.value }))}
              placeholder="Dr. Smith"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Start Date</Label>
              <Input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>End Date</Label>
              <Input type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Special Instructions</Label>
            <Textarea
              value={form.instructions}
              onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
              placeholder="Take with food, crush and mix with applesauce, etc."
              rows={2}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <Button variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="flex-1">
              {saving ? "Saving..." : existing ? "Update" : "Add Medication"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

// ─── Medication Card ──────────────────────────────────────────────────────────

function MedCard({
  med,
  onEdit,
  onDelete,
  onToggle,
  onToggleControlled,
}: {
  med: Doc<"medications">;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
  onToggleControlled: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className={cn("border rounded-xl p-4 space-y-2 transition-opacity", !med.isActive && "opacity-50")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium">{med.name}</span>
            <span className="text-sm text-muted-foreground">{med.dose}</span>
            <Badge variant="outline" className={cn("text-xs capitalize", med.type === "prn" ? "text-purple-600 border-purple-300" : "")}>
              {med.type === "prn" ? "PRN" : "Scheduled"}
            </Badge>
            {!med.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
            {med.isControlled && (
              <Badge variant="outline" className="text-xs gap-1 text-purple-700 border-purple-300 dark:text-purple-300 dark:border-purple-800">
                <Lock className="w-3 h-3" /> Controlled
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-xs text-muted-foreground capitalize">{med.route} · {med.frequency}</span>
            {med.prescriber && <span className="text-xs text-muted-foreground">Rx: {med.prescriber}</span>}
          </div>
          {med.type === "scheduled" && med.timeWindows.length > 0 && (
            <div className="flex gap-1 mt-2 flex-wrap">
              {med.timeWindows.map((tw) => (
                <span key={tw} className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
                  {TW_LABELS[tw]}
                </span>
              ))}
            </div>
          )}
          {med.instructions && (
            <p className="text-xs text-muted-foreground mt-1 italic">{med.instructions}</p>
          )}
          {(med.startDate || med.endDate) && (
            <p className="text-xs text-muted-foreground mt-1">
              {med.startDate && `From ${format(parseISO(med.startDate), "MMM d, yyyy")}`}
              {med.endDate && ` · Until ${format(parseISO(med.endDate), "MMM d, yyyy")}`}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onToggleControlled}
            title={med.isControlled ? "Unmark controlled substance" : "Mark as controlled substance"}
            className={cn("p-1.5 rounded-lg hover:bg-accent cursor-pointer transition-colors", med.isControlled ? "text-purple-700 dark:text-purple-300" : "text-muted-foreground")}
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
          <button onClick={onToggle} title={med.isActive ? "Deactivate" : "Activate"} className="p-1.5 rounded-lg hover:bg-accent cursor-pointer transition-colors">
            {med.isActive ? <ToggleRight className="w-4 h-4 text-green-700" /> : <ToggleLeft className="w-4 h-4 text-muted-foreground" />}
          </button>
          <button onClick={onEdit} className="p-1.5 rounded-lg hover:bg-accent cursor-pointer transition-colors">
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          {confirmDelete ? (
            <>
              <button onClick={onDelete} className="px-2 py-1 text-xs rounded-lg bg-red-100 text-red-700 hover:bg-red-200 cursor-pointer transition-colors">
                Confirm
              </button>
              <button onClick={() => setConfirmDelete(false)} className="px-2 py-1 text-xs rounded-lg hover:bg-accent cursor-pointer transition-colors">
                Cancel
              </button>
            </>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="p-1.5 rounded-lg hover:bg-accent cursor-pointer transition-colors">
              <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── History Tab ──────────────────────────────────────────────────────────────

const STATUS_ICONS: Record<string, React.FC<{ className?: string }>> = {
  given: CheckCircle2,
  refused: XCircle,
  held: PauseCircle,
  na: Clock,
};
const STATUS_COLORS: Record<string, string> = {
  given: "text-green-700",
  refused: "text-red-700",
  held: "text-amber-700",
  na: "text-muted-foreground",
};

function MedHistory({ leadId }: { leadId: Id<"leads"> }) {
  const history = useQuery(api.medications.getMedHistory, { leadId });

  if (!history) return <Skeleton className="h-32 w-full" />;
  if (history.length === 0) return (
    <p className="text-sm text-muted-foreground text-center py-8">No administration history in the last 30 days</p>
  );

  return (
    <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
      {history.sort((a, b) => b.date.localeCompare(a.date) || b._creationTime - a._creationTime).map((h) => {
        const Icon = STATUS_ICONS[h.status] ?? Clock;
        return (
          <div key={h._id} className="flex items-start gap-3 py-2 border-b last:border-0">
            <Icon className={cn("w-4 h-4 mt-0.5 shrink-0", STATUS_COLORS[h.status] ?? "")} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-medium text-sm">{h.medicationName}</span>
                <span className="text-xs text-muted-foreground shrink-0">
                  {format(parseISO(h.date), "MMM d")} · {TW_LABELS[h.timeWindow]}
                </span>
              </div>
              {h.note && <p className="text-xs text-muted-foreground mt-0.5">{h.note}</p>}
              {h.prnReason && <p className="text-xs text-blue-600 mt-0.5">Reason: {h.prnReason}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Main Tab Component ───────────────────────────────────────────────────────

export default function MedicationsTab({ lead }: { lead: Lead }) {
  const [showAdd, setShowAdd] = useState(false);
  const [editMed, setEditMed] = useState<Doc<"medications"> | null>(null);

  const meds = useQuery(api.medications.listByResident, { leadId: lead._id });
  const deleteMed = useMutation(api.medications.deleteMedication);
  const updateMed = useMutation(api.medications.updateMedication);
  const setControlled = useMutation(api.medSafety.setControlled);

  const handleDelete = async (id: Id<"medications">) => {
    try {
      await deleteMed({ id });
      toast.success("Medication removed");
    } catch {
      toast.error("Failed to remove medication");
    }
  };

  const handleToggle = async (med: Doc<"medications">) => {
    try {
      await updateMed({ id: med._id, isActive: !med.isActive });
      toast.success(med.isActive ? "Medication deactivated" : "Medication activated");
    } catch {
      toast.error("Failed to update medication");
    }
  };

  const active = meds?.filter((m) => m.isActive) ?? [];

  const handleToggleControlled = async (med: Doc<"medications">) => {
    try {
      await setControlled({ medicationId: med._id, isControlled: !med.isControlled });
      toast.success(med.isControlled ? "No longer counted each shift" : "Marked controlled. It will now appear in shift counts.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not update medication"));
    }
  };
  const inactive = meds?.filter((m) => !m.isActive) ?? [];

  return (
    <div className="space-y-4">
      {(showAdd || editMed) && (
        <MedFormDialog
          leadId={lead._id}
          existing={editMed ?? undefined}
          onClose={() => { setShowAdd(false); setEditMed(null); }}
        />
      )}

      <Tabs defaultValue="medications">
        <TabsList>
          <TabsTrigger value="medications">
            <Pill className="w-3.5 h-3.5 mr-1.5" />
            Medications
            {meds && active.length > 0 && (
              <Badge className="ml-2 h-4 text-xs px-1.5">{active.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="medications" className="mt-4 space-y-4">
          <MedReviewCard leadId={lead._id} />
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {meds === undefined ? "Loading..." : `${active.length} active medication${active.length !== 1 ? "s" : ""}`}
            </p>
            <Button size="sm" onClick={() => setShowAdd(true)}>
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Add Medication
            </Button>
          </div>

          {!meds ? (
            <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
          ) : active.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center">
                <Pill className="w-8 h-8 mx-auto mb-2 opacity-20" />
                <p className="text-sm text-muted-foreground">No active medications</p>
                <Button size="sm" className="mt-3" onClick={() => setShowAdd(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1.5" />
                  Add First Medication
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {active.map((med) => (
                <MedCard
                  key={med._id}
                  med={med}
                  onEdit={() => setEditMed(med)}
                  onDelete={() => handleDelete(med._id)}
                  onToggle={() => handleToggle(med)}
                  onToggleControlled={() => handleToggleControlled(med)}
                />
              ))}
            </div>
          )}

          {inactive.length > 0 && (
            <details className="group">
              <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground py-1">
                {inactive.length} inactive medication{inactive.length !== 1 ? "s" : ""}
              </summary>
              <div className="space-y-2 mt-2">
                {inactive.map((med) => (
                  <MedCard
                    key={med._id}
                    med={med}
                    onEdit={() => setEditMed(med)}
                    onDelete={() => handleDelete(med._id)}
                    onToggle={() => handleToggle(med)}
                    onToggleControlled={() => handleToggleControlled(med)}
                  />
                ))}
              </div>
            </details>
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Administration History — Last 30 Days</CardTitle>
            </CardHeader>
            <CardContent>
              <MedHistory leadId={lead._id} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
