import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { toast } from "sonner";
import {
  Plus, Pencil, Trash2, ChevronDown, ChevronUp,
  Target, CheckCircle2, Clock, XCircle, ClipboardList,
  Dumbbell, Salad, Brain, Users, ShieldAlert, Heart, Pill, MoreHorizontal,
  CalendarDays, HandHeart,
} from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions.ts";
import ShiftCarePlan from "@/components/care-plan/shift-care-plan.tsx";
import { format, isPast, parseISO } from "date-fns";
import { motion, AnimatePresence } from "motion/react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";

// ─── Types ────────────────────────────────────────────────────────────────────

type CarePlan = Doc<"care_plans">;
type Intervention = Doc<"care_plan_interventions">;

type Category = CarePlan["category"];
type PlanStatus = CarePlan["status"];

// ─── Category config ──────────────────────────────────────────────────────────

const CAT_CONFIG: Record<Category, {
  label: string;
  Icon: React.FC<{ className?: string }>;
  color: string;
  bg: string;
}> = {
  mobility:     { label: "Mobility",       Icon: Dumbbell,    color: "text-blue-700",   bg: "bg-blue-100"   },
  nutrition:    { label: "Nutrition",       Icon: Salad,       color: "text-green-700",  bg: "bg-green-100"  },
  cognitive:    { label: "Cognitive",       Icon: Brain,       color: "text-purple-700", bg: "bg-purple-100" },
  social:       { label: "Social",          Icon: Users,       color: "text-teal-700",   bg: "bg-teal-100"   },
  safety:       { label: "Safety",          Icon: ShieldAlert, color: "text-orange-700", bg: "bg-orange-100" },
  personal_care:{ label: "Personal Care",   Icon: Heart,       color: "text-pink-700",   bg: "bg-pink-100"   },
  pain:         { label: "Pain Management", Icon: Pill,        color: "text-red-700",    bg: "bg-red-100"    },
  other:        { label: "Other",           Icon: MoreHorizontal,color:"text-gray-700",  bg: "bg-gray-100"   },
};

const STATUS_CONFIG: Record<PlanStatus, { label: string; variant: "default" | "secondary" | "outline" }> = {
  active:       { label: "Active",       variant: "default"   },
  met:          { label: "Goal Met",     variant: "secondary" },
  discontinued: { label: "Discontinued", variant: "outline"   },
};

// ─── Plan dialog ──────────────────────────────────────────────────────────────

type PlanForm = {
  category: Category | "";
  goal: string;
  reviewDate: string;
  notes: string;
};

const EMPTY_PLAN_FORM: PlanForm = { category: "", goal: "", reviewDate: "", notes: "" };

function PlanDialog({
  open, onClose, editing, leadId,
}: {
  open: boolean;
  onClose: () => void;
  editing: CarePlan | null;
  leadId: Id<"leads">;
}) {
  const createPlan = useMutation(api.carePlans.createPlan);
  const updatePlan = useMutation(api.carePlans.updatePlan);
  const [form, setForm] = useState<PlanForm>(
    editing
      ? { category: editing.category, goal: editing.goal, reviewDate: editing.reviewDate ?? "", notes: editing.notes ?? "" }
      : EMPTY_PLAN_FORM
  );
  const [saving, setSaving] = useState(false);
  const setF = <K extends keyof PlanForm>(k: K, v: PlanForm[K]) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async () => {
    if (!form.category || !form.goal.trim()) {
      toast.error("Category and goal are required");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updatePlan({
          id: editing._id,
          category: form.category as Category,
          goal: form.goal.trim(),
          reviewDate: form.reviewDate || undefined,
          notes: form.notes || undefined,
        });
        toast.success("Care plan updated");
      } else {
        await createPlan({
          leadId,
          category: form.category as Category,
          goal: form.goal.trim(),
          reviewDate: form.reviewDate || undefined,
          notes: form.notes || undefined,
        });
        toast.success("Care plan created");
      }
      onClose();
    } catch {
      toast.error("Failed to save care plan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Care Plan" : "New Care Plan"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <Label>Category</Label>
            <Select value={form.category} onValueChange={(v) => setF("category", v as Category)}>
              <SelectTrigger><SelectValue placeholder="Select category…" /></SelectTrigger>
              <SelectContent>
                {(Object.keys(CAT_CONFIG) as Category[]).map((c) => (
                  <SelectItem key={c} value={c}>{CAT_CONFIG[c].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Goal</Label>
            <Textarea
              placeholder="e.g. Resident will ambulate 50 ft with walker independently by next review"
              value={form.goal}
              onChange={(e) => setF("goal", e.target.value)}
              rows={3}
            />
          </div>
          <div>
            <Label>Review Date</Label>
            <Input type="date" value={form.reviewDate} onChange={(e) => setF("reviewDate", e.target.value)} />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              placeholder="Any additional context…"
              value={form.notes}
              onChange={(e) => setF("notes", e.target.value)}
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving}>{saving ? "Saving…" : "Save Plan"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Intervention row ─────────────────────────────────────────────────────────

function InterventionRow({
  item, planId, leadId,
}: {
  item: Intervention;
  planId: Id<"care_plans">;
  leadId: Id<"leads">;
}) {
  const toggle = useMutation(api.carePlans.toggleIntervention);
  const deleteI = useMutation(api.carePlans.deleteIntervention);
  const updateI = useMutation(api.carePlans.updateIntervention);
  const [editing, setEditing] = useState(false);
  const [desc, setDesc] = useState(item.description);
  const [freq, setFreq] = useState(item.frequency ?? "");
  const [role, setRole] = useState(item.assignedRole ?? "");

  const handleToggle = async () => {
    try { await toggle({ id: item._id }); }
    catch { toast.error("Failed to update"); }
  };

  const handleSave = async () => {
    try {
      await updateI({ id: item._id, description: desc.trim(), frequency: freq || undefined, assignedRole: role || undefined });
      setEditing(false);
    } catch {
      toast.error("Failed to update");
    }
  };

  const handleDelete = async () => {
    try { await deleteI({ id: item._id }); }
    catch { toast.error("Failed to delete"); }
  };

  return (
    <div className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${item.isCompleted ? "bg-muted/30 opacity-70" : "bg-card"}`}>
      <Checkbox
        checked={item.isCompleted}
        onCheckedChange={handleToggle}
        className="mt-0.5 cursor-pointer"
      />
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="space-y-2">
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} className="h-8 text-sm" placeholder="Intervention description" />
            <div className="flex gap-2">
              <Input value={freq} onChange={(e) => setFreq(e.target.value)} className="h-7 text-xs" placeholder="Frequency (e.g. Daily)" />
              <Input value={role} onChange={(e) => setRole(e.target.value)} className="h-7 text-xs" placeholder="Role (e.g. CNA)" />
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" className="h-7 text-xs" onClick={handleSave}>Save</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <p className={`text-sm ${item.isCompleted ? "line-through text-muted-foreground" : ""}`}>{item.description}</p>
            <div className="flex items-center gap-2 mt-0.5">
              {item.frequency && <span className="text-xs text-muted-foreground">{item.frequency}</span>}
              {item.assignedRole && <Badge variant="outline" className="text-[10px] h-4 px-1.5">{item.assignedRole}</Badge>}
              {item.isCompleted && item.completedAt && (
                <span className="text-[10px] text-muted-foreground">
                  Done {format(new Date(item.completedAt), "M/d/yy")}
                </span>
              )}
            </div>
          </>
        )}
      </div>
      {!editing && (
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={() => setEditing(true)} className="p-1 rounded hover:bg-accent cursor-pointer">
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button onClick={handleDelete} className="p-1 rounded hover:bg-accent cursor-pointer">
            <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Add intervention inline ──────────────────────────────────────────────────

function AddInterventionForm({
  planId, leadId, nextOrder, onDone,
}: {
  planId: Id<"care_plans">;
  leadId: Id<"leads">;
  nextOrder: number;
  onDone: () => void;
}) {
  const addIntervention = useMutation(api.carePlans.addIntervention);
  const [desc, setDesc] = useState("");
  const [freq, setFreq] = useState("");
  const [role, setRole] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!desc.trim()) return;
    setSaving(true);
    try {
      await addIntervention({ planId, leadId, description: desc.trim(), frequency: freq || undefined, assignedRole: role || undefined, order: nextOrder });
      setDesc(""); setFreq(""); setRole("");
      onDone();
    } catch {
      toast.error("Failed to add intervention");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed p-3 space-y-2">
      <Input
        autoFocus
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") handleSave(); if (e.key === "Escape") onDone(); }}
        className="text-sm"
        placeholder="Describe the intervention…"
      />
      <div className="flex gap-2">
        <Input value={freq} onChange={(e) => setFreq(e.target.value)} className="h-7 text-xs" placeholder="Frequency (e.g. Daily, BID)" />
        <Input value={role} onChange={(e) => setRole(e.target.value)} className="h-7 text-xs" placeholder="Role (e.g. CNA)" />
      </div>
      <div className="flex gap-1.5">
        <Button size="sm" className="h-7 text-xs" onClick={handleSave} disabled={saving || !desc.trim()}>Add</Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

// ─── Single care plan card ────────────────────────────────────────────────────

function CarePlanCard({
  plan, leadId, onEdit,
}: {
  plan: CarePlan;
  leadId: Id<"leads">;
  onEdit: () => void;
}) {
  const deletePlan = useMutation(api.carePlans.deletePlan);
  const updatePlan = useMutation(api.carePlans.updatePlan);
  const interventions = useQuery(api.carePlans.listInterventions, { planId: plan._id }) ?? [];
  const [expanded, setExpanded] = useState(plan.status === "active");
  const [addingI, setAddingI] = useState(false);

  const { label, Icon, color, bg } = CAT_CONFIG[plan.category];
  const { label: statusLabel, variant } = STATUS_CONFIG[plan.status];

  const reviewOverdue = plan.reviewDate && isPast(parseISO(plan.reviewDate)) && plan.status === "active";
  const doneCount = interventions.filter((i) => i.isCompleted).length;

  const handleDelete = async () => {
    await deletePlan({ id: plan._id });
    toast.success("Care plan deleted");
  };

  const handleStatusChange = async (status: PlanStatus) => {
    await updatePlan({ id: plan._id, status });
    toast.success(`Marked as ${STATUS_CONFIG[status].label}`);
  };

  const sortedInterventions = [...interventions].sort((a, b) => a.order - b.order);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-xl border shadow-sm overflow-hidden ${plan.status !== "active" ? "opacity-70" : ""}`}
    >
      {/* Card header */}
      <div
        className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-muted/20 transition-colors"
        onClick={() => setExpanded((p) => !p)}
      >
        <div className={`w-8 h-8 rounded-lg ${bg} flex items-center justify-center shrink-0 mt-0.5`}>
          <Icon className={`w-4 h-4 ${color}`} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${bg} ${color}`}>{label}</span>
            <Badge variant={variant} className="text-xs">{statusLabel}</Badge>
            {reviewOverdue && (
              <Badge variant="destructive" className="text-xs gap-1">
                <CalendarDays className="w-3 h-3" />Review overdue
              </Badge>
            )}
          </div>
          <p className="text-sm font-medium mt-1 leading-snug">{plan.goal}</p>
          <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
            {plan.reviewDate && (
              <span className="flex items-center gap-1">
                <CalendarDays className="w-3 h-3" />
                Review: {format(parseISO(plan.reviewDate), "MMM d, yyyy")}
              </span>
            )}
            {interventions.length > 0 && (
              <span>{doneCount}/{interventions.length} interventions done</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button onClick={onEdit} className="p-1.5 rounded hover:bg-accent cursor-pointer">
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button onClick={handleDelete} className="p-1.5 rounded hover:bg-accent cursor-pointer">
            <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
        </div>
      </div>

      {/* Expanded body */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 border-t pt-3 space-y-3">
              {plan.notes && (
                <p className="text-xs text-muted-foreground italic">{plan.notes}</p>
              )}

              {/* Interventions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Interventions</p>
                  {plan.status === "active" && (
                    <button
                      onClick={() => setAddingI(true)}
                      className="flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />Add
                    </button>
                  )}
                </div>

                {sortedInterventions.length === 0 && !addingI && (
                  <p className="text-xs text-muted-foreground py-1">No interventions yet. Add one above.</p>
                )}

                {sortedInterventions.map((i) => (
                  <InterventionRow key={i._id} item={i} planId={plan._id} leadId={leadId} />
                ))}

                {addingI && (
                  <AddInterventionForm
                    planId={plan._id}
                    leadId={leadId}
                    nextOrder={interventions.length}
                    onDone={() => setAddingI(false)}
                  />
                )}
              </div>

              {/* Status actions */}
              {plan.status === "active" && (
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 text-xs gap-1"
                    onClick={() => handleStatusChange("met")}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />Mark Goal Met
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs gap-1 text-muted-foreground"
                    onClick={() => handleStatusChange("discontinued")}
                  >
                    <XCircle className="w-3.5 h-3.5" />Discontinue
                  </Button>
                </div>
              )}
              {plan.status !== "active" && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => handleStatusChange("active")}
                >
                  Reactivate
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── Main tab ─────────────────────────────────────────────────────────────────

export default function CarePlansTab({ leadId }: { leadId: Id<"leads"> }) {
  const plans = useQuery(api.carePlans.listForLead, { leadId });
  const { can } = usePermissions();
  const canChartView = can("care_charting", "edit");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<CarePlan | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "met" | "discontinued">("all");

  const loading = plans === undefined;

  const openNew = () => { setEditingPlan(null); setDialogOpen(true); };
  const openEdit = (p: CarePlan) => { setEditingPlan(p); setDialogOpen(true); };

  const filtered = plans?.filter((p) => filter === "all" || p.status === filter) ?? [];

  const activePlans = plans?.filter((p) => p.status === "active") ?? [];
  const metPlans = plans?.filter((p) => p.status === "met") ?? [];

  return (
    <div className="space-y-4">
      {canChartView && (
        <section className="space-y-3">
          <div>
            <h3 className="font-semibold text-base flex items-center gap-2"><HandHeart className="w-4 h-4 text-primary" />Shift care plan</h3>
            <p className="text-xs text-muted-foreground mt-0.5">What caregivers chart each shift. Resolved items keep their charting history.</p>
          </div>
          <ShiftCarePlan leadId={leadId} canEdit={can("care_charting", "manage")} />
        </section>
      )}

      {/* Summary bar */}
      {!loading && plans && plans.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border bg-card p-3 text-center">
            <p className="text-2xl font-bold text-primary">{activePlans.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center justify-center gap-1">
              <Clock className="w-3 h-3" />Active Plans
            </p>
          </div>
          <div className="rounded-xl border bg-card p-3 text-center">
            <p className="text-2xl font-bold text-green-700">{metPlans.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center justify-center gap-1">
              <CheckCircle2 className="w-3 h-3" />Goals Met
            </p>
          </div>
          <div className="rounded-xl border bg-card p-3 text-center">
            <p className="text-2xl font-bold">{plans.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center justify-center gap-1">
              <ClipboardList className="w-3 h-3" />Total Plans
            </p>
          </div>
        </div>
      )}

      {/* Header + filter */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-base">Goal care plans</h3>
          {!loading && (
            <div className="flex gap-1">
              {(["all", "active", "met", "discontinued"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`text-xs px-2.5 py-1 rounded-full border font-medium transition-colors cursor-pointer ${
                    filter === f
                      ? "bg-primary text-primary-foreground border-transparent"
                      : "hover:bg-accent border-border"
                  }`}
                >
                  {f === "all" ? "All" : f === "met" ? "Goal Met" : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
          )}
        </div>
        <Button size="sm" onClick={openNew}>
          <Plus className="w-4 h-4 mr-1" />New Plan
        </Button>
      </div>

      {/* Plan list */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
            <EmptyTitle>{filter === "all" ? "No care plans yet" : `No ${filter} plans`}</EmptyTitle>
            <EmptyDescription>
              {filter === "all"
                ? "Create individualized care plans with goals and interventions for this resident."
                : `No plans with status "${filter}" found.`}
            </EmptyDescription>
          </EmptyHeader>
          {filter === "all" && (
            <EmptyContent>
              <Button size="sm" onClick={openNew}><Plus className="w-4 h-4 mr-1" />New Plan</Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="space-y-3">
          {filtered.map((plan) => (
            <CarePlanCard key={plan._id} plan={plan} leadId={leadId} onEdit={() => openEdit(plan)} />
          ))}
        </div>
      )}

      {/* Dialog */}
      {dialogOpen && (
        <PlanDialog
          open={dialogOpen}
          onClose={() => { setDialogOpen(false); setEditingPlan(null); }}
          editing={editingPlan}
          leadId={leadId}
        />
      )}
    </div>
  );
}
