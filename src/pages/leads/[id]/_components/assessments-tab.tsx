import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty";
import { ClipboardList, PlusCircle, Pencil, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { format } from "date-fns";
import StateAssessmentCard from "./state-assessment/state-assessment-card.tsx";

type AssessmentType = "adl" | "fall_risk" | "cognitive" | "pain" | "nutrition" | "general";
type AssessmentStatus = "pending" | "in_progress" | "completed";

const TYPE_LABELS: Record<AssessmentType, string> = {
  adl: "Activities of Daily Living",
  fall_risk: "Fall Risk",
  cognitive: "Cognitive Status",
  pain: "Pain Assessment",
  nutrition: "Nutritional Assessment",
  general: "General / Intake",
};

const STATUS_COLORS: Record<AssessmentStatus, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  in_progress: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  completed: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
};

const ADL_LABELS = ["Bathing", "Dressing", "Toileting", "Transferring", "Continence", "Feeding"] as const;
const ADL_KEYS = ["adlBathing", "adlDressing", "adlToileting", "adlTransferring", "adlContinence", "adlFeeding"] as const;
const ADL_SCORES = [
  { value: 1, label: "1 - Independent" },
  { value: 2, label: "2 - Supervision" },
  { value: 3, label: "3 - Limited Assist" },
  { value: 4, label: "4 - Extensive Assist" },
  { value: 5, label: "5 - Total Dependence" },
];

type Assessment = {
  _id: Id<"assessments">;
  _creationTime: number;
  leadId: Id<"leads">;
  assessmentType: AssessmentType;
  status: AssessmentStatus;
  assignedTo?: Id<"users">;
  scheduledDate?: string;
  completedDate?: string;
  adlBathing?: number;
  adlDressing?: number;
  adlToileting?: number;
  adlTransferring?: number;
  adlContinence?: number;
  adlFeeding?: number;
  fallRiskScore?: number;
  fallRiskLevel?: "low" | "moderate" | "high";
  fallHistoryPrior?: boolean;
  fallAidsUsed?: string;
  cognitiveScore?: number;
  cognitiveLevel?: "normal" | "mild" | "moderate" | "severe";
  painScore?: number;
  painLocation?: string;
  painFrequency?: string;
  nutritionWeight?: number;
  nutritionBmi?: number;
  nutritionRisk?: "low" | "medium" | "high";
  notes?: string;
  recommendations?: string;
  assigneeName?: string | null;
  creatorName?: string | null;
};

type FormState = {
  assessmentType: AssessmentType;
  status: AssessmentStatus;
  assignedTo: string;
  scheduledDate: string;
  completedDate: string;
  adlBathing: string; adlDressing: string; adlToileting: string;
  adlTransferring: string; adlContinence: string; adlFeeding: string;
  fallRiskScore: string; fallRiskLevel: string; fallHistoryPrior: boolean; fallAidsUsed: string;
  cognitiveScore: string; cognitiveLevel: string;
  painScore: string; painLocation: string; painFrequency: string;
  nutritionWeight: string; nutritionBmi: string; nutritionRisk: string;
  notes: string; recommendations: string;
};

const DEFAULT_FORM: FormState = {
  assessmentType: "general",
  status: "pending",
  assignedTo: "",
  scheduledDate: "",
  completedDate: "",
  adlBathing: "", adlDressing: "", adlToileting: "",
  adlTransferring: "", adlContinence: "", adlFeeding: "",
  fallRiskScore: "", fallRiskLevel: "", fallHistoryPrior: false, fallAidsUsed: "",
  cognitiveScore: "", cognitiveLevel: "",
  painScore: "", painLocation: "", painFrequency: "",
  nutritionWeight: "", nutritionBmi: "", nutritionRisk: "",
  notes: "", recommendations: "",
};

function toFormState(a: Assessment, staff: { _id: Id<"users"> }[]): FormState {
  return {
    assessmentType: a.assessmentType,
    status: a.status,
    assignedTo: a.assignedTo ? (staff.find((s) => s._id === a.assignedTo)?._id ?? "") : "",
    scheduledDate: a.scheduledDate ?? "",
    completedDate: a.completedDate ?? "",
    adlBathing: a.adlBathing?.toString() ?? "",
    adlDressing: a.adlDressing?.toString() ?? "",
    adlToileting: a.adlToileting?.toString() ?? "",
    adlTransferring: a.adlTransferring?.toString() ?? "",
    adlContinence: a.adlContinence?.toString() ?? "",
    adlFeeding: a.adlFeeding?.toString() ?? "",
    fallRiskScore: a.fallRiskScore?.toString() ?? "",
    fallRiskLevel: a.fallRiskLevel ?? "",
    fallHistoryPrior: a.fallHistoryPrior ?? false,
    fallAidsUsed: a.fallAidsUsed ?? "",
    cognitiveScore: a.cognitiveScore?.toString() ?? "",
    cognitiveLevel: a.cognitiveLevel ?? "",
    painScore: a.painScore?.toString() ?? "",
    painLocation: a.painLocation ?? "",
    painFrequency: a.painFrequency ?? "",
    nutritionWeight: a.nutritionWeight?.toString() ?? "",
    nutritionBmi: a.nutritionBmi?.toString() ?? "",
    nutritionRisk: a.nutritionRisk ?? "",
    notes: a.notes ?? "",
    recommendations: a.recommendations ?? "",
  };
}

function formToArgs(form: FormState, leadId: Id<"leads">) {
  const num = (v: string) => (v ? parseFloat(v) : undefined);
  return {
    leadId,
    assessmentType: form.assessmentType,
    status: form.status,
    assignedTo: form.assignedTo ? (form.assignedTo as Id<"users">) : undefined,
    scheduledDate: form.scheduledDate || undefined,
    completedDate: form.completedDate || undefined,
    adlBathing: num(form.adlBathing),
    adlDressing: num(form.adlDressing),
    adlToileting: num(form.adlToileting),
    adlTransferring: num(form.adlTransferring),
    adlContinence: num(form.adlContinence),
    adlFeeding: num(form.adlFeeding),
    fallRiskScore: num(form.fallRiskScore),
    fallRiskLevel: (form.fallRiskLevel || undefined) as "low" | "moderate" | "high" | undefined,
    fallHistoryPrior: form.fallHistoryPrior || undefined,
    fallAidsUsed: form.fallAidsUsed || undefined,
    cognitiveScore: num(form.cognitiveScore),
    cognitiveLevel: (form.cognitiveLevel || undefined) as "normal" | "mild" | "moderate" | "severe" | undefined,
    painScore: num(form.painScore),
    painLocation: form.painLocation || undefined,
    painFrequency: form.painFrequency || undefined,
    nutritionWeight: num(form.nutritionWeight),
    nutritionBmi: num(form.nutritionBmi),
    nutritionRisk: (form.nutritionRisk || undefined) as "low" | "medium" | "high" | undefined,
    notes: form.notes || undefined,
    recommendations: form.recommendations || undefined,
  };
}

function AssessmentDialog({
  open,
  onClose,
  leadId,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  leadId: Id<"leads">;
  initial?: Assessment | null;
}) {
  const staff = useQuery(api.assessments.listNursingStaff, {}) ?? [];
  const create = useMutation(api.assessments.create);
  const update = useMutation(api.assessments.update);
  const remove = useMutation(api.assessments.remove);

  const [form, setForm] = useState<FormState>(
    initial ? toFormState(initial, staff) : DEFAULT_FORM,
  );
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function handleSave() {
    setSaving(true);
    try {
      const args = formToArgs(form, leadId);
      if (initial) {
        await update({ id: initial._id, ...args });
      } else {
        await create(args);
      }
      toast.success(initial ? "Assessment updated" : "Assessment created");
      onClose();
    } catch {
      toast.error("Failed to save assessment");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!initial) return;
    setSaving(true);
    try {
      await remove({ id: initial._id });
      toast.success("Assessment deleted");
      onClose();
    } catch {
      toast.error("Failed to delete");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Assessment" : "New Assessment"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Type / Status / Assign */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Assessment Type</Label>
              <Select value={form.assessmentType} onValueChange={(v) => set("assessmentType", v as AssessmentType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(TYPE_LABELS).map(([k, l]) => (
                    <SelectItem key={k} value={k}>{l}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Status</Label>
              <Select value={form.status} onValueChange={(v) => set("status", v as AssessmentStatus)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Assigned To</Label>
              <Select value={form.assignedTo || "none"} onValueChange={(v) => set("assignedTo", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {staff.map((s) => <SelectItem key={s._id} value={s._id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Scheduled Date</Label>
              <Input type="date" value={form.scheduledDate} onChange={(e) => set("scheduledDate", e.target.value)} />
            </div>
          </div>

          {/* ADL Section */}
          {form.assessmentType === "adl" && (
            <div className="space-y-2">
              <div className="font-medium text-sm text-muted-foreground uppercase tracking-wide">ADL Scores</div>
              <div className="grid grid-cols-2 gap-3">
                {ADL_LABELS.map((label, i) => (
                  <div key={label} className="space-y-1">
                    <Label>{label}</Label>
                    <Select
                      value={form[ADL_KEYS[i]] || "none"}
                      onValueChange={(v) => set(ADL_KEYS[i], v === "none" ? "" : v)}
                    >
                      <SelectTrigger><SelectValue placeholder="Not scored" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not scored</SelectItem>
                        {ADL_SCORES.map((s) => <SelectItem key={s.value} value={s.value.toString()}>{s.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Fall Risk */}
          {form.assessmentType === "fall_risk" && (
            <div className="space-y-3">
              <div className="font-medium text-sm text-muted-foreground uppercase tracking-wide">Fall Risk (Morse Scale)</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Score (0–45)</Label>
                  <Input type="number" min={0} max={45} value={form.fallRiskScore} onChange={(e) => set("fallRiskScore", e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-1">
                  <Label>Risk Level</Label>
                  <Select value={form.fallRiskLevel || "none"} onValueChange={(v) => set("fallRiskLevel", v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                      <SelectItem value="moderate">Moderate</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Prior Fall History</Label>
                  <Select value={form.fallHistoryPrior ? "yes" : "no"} onValueChange={(v) => set("fallHistoryPrior", v === "yes")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="no">No</SelectItem>
                      <SelectItem value="yes">Yes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Mobility Aids Used</Label>
                  <Input value={form.fallAidsUsed} onChange={(e) => set("fallAidsUsed", e.target.value)} placeholder="e.g. walker, cane" />
                </div>
              </div>
            </div>
          )}

          {/* Cognitive */}
          {form.assessmentType === "cognitive" && (
            <div className="space-y-3">
              <div className="font-medium text-sm text-muted-foreground uppercase tracking-wide">Cognitive Status (MMSE)</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>MMSE Score (0–30)</Label>
                  <Input type="number" min={0} max={30} value={form.cognitiveScore} onChange={(e) => set("cognitiveScore", e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-1">
                  <Label>Impairment Level</Label>
                  <Select value={form.cognitiveLevel || "none"} onValueChange={(v) => set("cognitiveLevel", v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      <SelectItem value="normal">Normal (25–30)</SelectItem>
                      <SelectItem value="mild">Mild (18–24)</SelectItem>
                      <SelectItem value="moderate">Moderate (10–17)</SelectItem>
                      <SelectItem value="severe">Severe (0–9)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {/* Pain */}
          {form.assessmentType === "pain" && (
            <div className="space-y-3">
              <div className="font-medium text-sm text-muted-foreground uppercase tracking-wide">Pain Assessment (NRS)</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Pain Score (0–10)</Label>
                  <Input type="number" min={0} max={10} value={form.painScore} onChange={(e) => set("painScore", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Location</Label>
                  <Input value={form.painLocation} onChange={(e) => set("painLocation", e.target.value)} placeholder="e.g. lower back" />
                </div>
                <div className="space-y-1 col-span-2">
                  <Label>Frequency</Label>
                  <Input value={form.painFrequency} onChange={(e) => set("painFrequency", e.target.value)} placeholder="e.g. constant, intermittent" />
                </div>
              </div>
            </div>
          )}

          {/* Nutrition */}
          {form.assessmentType === "nutrition" && (
            <div className="space-y-3">
              <div className="font-medium text-sm text-muted-foreground uppercase tracking-wide">Nutritional Assessment</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Weight (lbs)</Label>
                  <Input type="number" value={form.nutritionWeight} onChange={(e) => set("nutritionWeight", e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>BMI</Label>
                  <Input type="number" step="0.1" value={form.nutritionBmi} onChange={(e) => set("nutritionBmi", e.target.value)} />
                </div>
                <div className="space-y-1 col-span-2">
                  <Label>Nutrition Risk Level</Label>
                  <Select value={form.nutritionRisk || "none"} onValueChange={(v) => set("nutritionRisk", v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      <SelectItem value="low">Low Risk</SelectItem>
                      <SelectItem value="medium">Medium Risk</SelectItem>
                      <SelectItem value="high">High Risk</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {/* Completed date */}
          {form.status === "completed" && (
            <div className="space-y-1">
              <Label>Completed Date</Label>
              <Input type="date" value={form.completedDate} onChange={(e) => set("completedDate", e.target.value)} />
            </div>
          )}

          {/* Notes */}
          <div className="space-y-1">
            <Label>Clinical Notes</Label>
            <Textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Observations, findings..." />
          </div>
          <div className="space-y-1">
            <Label>Recommendations</Label>
            <Textarea rows={2} value={form.recommendations} onChange={(e) => set("recommendations", e.target.value)} placeholder="Care plan recommendations..." />
          </div>
        </div>

        <DialogFooter className="flex gap-2 justify-between">
          {initial && (
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={saving}>Delete</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssessmentCard({ assessment, onEdit }: { assessment: Assessment; onEdit: () => void }) {
  const [expanded, setExpanded] = useState(false);

  const hasTypeDetail = assessment.assessmentType === "adl"
    ? [assessment.adlBathing, assessment.adlDressing, assessment.adlToileting].some((v) => v != null)
    : assessment.assessmentType === "fall_risk"
    ? assessment.fallRiskScore != null || !!assessment.fallRiskLevel
    : assessment.assessmentType === "cognitive"
    ? assessment.cognitiveScore != null || !!assessment.cognitiveLevel
    : assessment.assessmentType === "pain"
    ? assessment.painScore != null
    : assessment.assessmentType === "nutrition"
    ? assessment.nutritionWeight != null
    : false;
  // Notes alone are worth expanding for (e.g. imported state assessments)
  const hasScores = hasTypeDetail || !!assessment.notes || !!assessment.recommendations;

  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{TYPE_LABELS[assessment.assessmentType]}</span>
            <Badge className={cn("text-xs", STATUS_COLORS[assessment.status])}>
              {assessment.status.replace("_", " ")}
            </Badge>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="sm" className="h-7 px-2 cursor-pointer" onClick={onEdit}>
              <Pencil className="w-3 h-3" />
            </Button>
            {hasScores && (
              <Button variant="ghost" size="sm" className="h-7 px-2 cursor-pointer" onClick={() => setExpanded((e) => !e)}>
                {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </Button>
            )}
          </div>
        </div>
        <div className="text-xs text-muted-foreground space-y-0.5 mt-1">
          {assessment.assigneeName && <div>Assigned to: {assessment.assigneeName}</div>}
          {assessment.scheduledDate && <div>Scheduled: {format(new Date(assessment.scheduledDate), "MMM d, yyyy")}</div>}
          {assessment.completedDate && <div>Completed: {format(new Date(assessment.completedDate), "MMM d, yyyy")}</div>}
          <div>Created: {format(new Date(assessment._creationTime), "MMM d, yyyy")}</div>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="px-4 pb-4 pt-0 space-y-2 text-sm">
          {assessment.assessmentType === "adl" && (
            <div className="grid grid-cols-3 gap-2">
              {ADL_LABELS.map((label, i) => {
                const val = assessment[ADL_KEYS[i]];
                return val != null ? (
                  <div key={label} className="flex justify-between text-xs bg-muted rounded px-2 py-1">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium">{val}</span>
                  </div>
                ) : null;
              })}
            </div>
          )}
          {assessment.assessmentType === "fall_risk" && (
            <div className="space-y-1 text-sm">
              {assessment.fallRiskScore != null && <div>Morse Score: <strong>{assessment.fallRiskScore}</strong></div>}
              {assessment.fallRiskLevel && <div>Risk Level: <strong className="capitalize">{assessment.fallRiskLevel}</strong></div>}
              {assessment.fallAidsUsed && <div>Aids: {assessment.fallAidsUsed}</div>}
            </div>
          )}
          {assessment.assessmentType === "cognitive" && (
            <div className="space-y-1 text-sm">
              {assessment.cognitiveScore != null && <div>MMSE Score: <strong>{assessment.cognitiveScore}/30</strong></div>}
              {assessment.cognitiveLevel && <div>Level: <strong className="capitalize">{assessment.cognitiveLevel}</strong></div>}
            </div>
          )}
          {assessment.assessmentType === "pain" && (
            <div className="space-y-1 text-sm">
              {assessment.painScore != null && <div>Pain Score: <strong>{assessment.painScore}/10</strong></div>}
              {assessment.painLocation && <div>Location: {assessment.painLocation}</div>}
            </div>
          )}
          {assessment.assessmentType === "nutrition" && (
            <div className="space-y-1 text-sm">
              {assessment.nutritionWeight != null && <div>Weight: <strong>{assessment.nutritionWeight} lbs</strong></div>}
              {assessment.nutritionBmi != null && <div>BMI: <strong>{assessment.nutritionBmi}</strong></div>}
              {assessment.nutritionRisk && <div>Risk: <strong className="capitalize">{assessment.nutritionRisk}</strong></div>}
            </div>
          )}
          {assessment.notes && (
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1">Notes</div>
              <p className="text-sm whitespace-pre-wrap">{assessment.notes}</p>
            </div>
          )}
          {assessment.recommendations && (
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1">Recommendations</div>
              <p className="text-sm whitespace-pre-wrap">{assessment.recommendations}</p>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}

export default function AssessmentsTab({ leadId }: { leadId: Id<"leads"> }) {
  const assessments = useQuery(api.assessments.listForLead, { leadId });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<Assessment | null>(null);

  function openNew() { setEditItem(null); setDialogOpen(true); }
  function openEdit(a: Assessment) { setEditItem(a); setDialogOpen(true); }

  if (assessments === undefined) {
    return (
      <div className="space-y-3 p-4">
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4">
      <StateAssessmentCard leadId={leadId} />
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold">Clinical screenings</div>
          <div className="text-xs text-muted-foreground">{assessments.length} total</div>
        </div>
        <Button size="sm" onClick={openNew} className="cursor-pointer">
          <PlusCircle className="w-4 h-4 mr-1" /> New Assessment
        </Button>
      </div>

      {assessments.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
            <EmptyTitle>No assessments yet</EmptyTitle>
            <EmptyDescription>Add ADL, fall risk, or cognitive assessments</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={openNew} className="cursor-pointer">New Assessment</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {assessments.map((a) => (
            <AssessmentCard key={a._id} assessment={a as Assessment} onEdit={() => openEdit(a as Assessment)} />
          ))}
        </div>
      )}

      <AssessmentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        leadId={leadId}
        initial={editItem}
      />
    </div>
  );
}
