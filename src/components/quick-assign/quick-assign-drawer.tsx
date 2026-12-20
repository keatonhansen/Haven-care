import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { HandHeart, LayoutGrid, ListTodo, Phone, Shirt, Tv, Wrench, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ASSIGN_KINDS, ASSIGN_LABELS, assignProblem, isDepartmentKind, type AssignKind } from "@/convex/quickAssignLogic.ts";
import { DACS_LABELS, overrideProblem } from "@/convex/staffReadinessLogic.ts";
import { DacsBadge } from "@/components/staff-readiness/readiness-badges.tsx";
import DacsOverrideField from "@/components/staff-readiness/dacs-override-field.tsx";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import SearchableCombobox, { type ComboOption } from "@/components/searchable-combobox.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localDay } from "@/lib/med-safety.ts";
import { cn } from "@/lib/utils.ts";

const KIND_ICONS: Record<AssignKind, LucideIcon> = {
  task: ListTodo, care: HandHeart, maintenance: Wrench, laundry: Shirt, phone_mount: Phone, tv_mount: Tv,
};
const PRIORITIES = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "urgent", label: "Urgent" },
] as const;
type Priority = (typeof PRIORITIES)[number]["value"];

const errorText = (e: unknown) =>
  e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string"
    ? (e.data as { message: string }).message
    : "Couldn't save. Please try again.";

function Form({ onDone }: { onDone: () => void }) {
  const { homeId } = useHomeCommunity();
  const [today] = useState(() => localDay(new Date()));
  const options = useQuery(api.quickAssign.options, { locationId: homeId, today });
  const create = useMutation(api.quickAssign.create);

  const [kind, setKind] = useState<AssignKind>("task");
  const [leadId, setLeadId] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [dueDate, setDueDate] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);
  const department = isDepartmentKind(kind);

  const residentOptions: ComboOption[] | undefined = options?.residents;
  const staffOptions: ComboOption[] | undefined = options?.staff.map((s) => ({
    id: s.id, label: s.label, hint: `${s.hint ?? ""}${s.openTasks ? ` · ${s.openTasks} open` : ""}`.replace(/^ · /, ""),
    tag: (
      <span className="flex gap-1">
        {s.dacs !== "cleared" && <DacsBadge status={s.dacs} short />}
        {s.onShift && <StatusBadge tone="success">On shift</StatusBadge>}
      </span>
    ),
  }));
  const picked = options?.staff.find((s) => s.id === assignee);
  // Resident work needs DACS clearance; department requests without a resident don't
  const dacsBlocked = !!picked && picked.dacs !== "cleared" && (!department || !!leadId);

  const submit = async () => {
    const problem = assignProblem({ kind, title, details, hasResident: !!leadId, dueDate: dueDate || undefined });
    if (problem) return void toast.error(problem);
    if (dacsBlocked) {
      if (!options?.canOverride) return void toast.error("This person isn't DACS-cleared yet. Ask an administrator for a supervised override.");
      const overrideErr = overrideProblem(overrideReason);
      if (overrideErr) return void toast.error(overrideErr);
    }
    setSaving(true);
    try {
      const res = await create({
        kind, title, details: details || undefined, priority, today, locationId: homeId,
        leadId: (leadId ?? undefined) as Id<"leads"> | undefined,
        assignedTo: (assignee ?? undefined) as Id<"users"> | undefined,
        dueDate: dueDate || undefined,
        overrideReason: dacsBlocked ? overrideReason.trim() : undefined,
      });
      toast.success(res.type === "work_order"
        ? `Work order created${res.assigneeName ? ` and sent to ${res.assigneeName}` : ""}`
        : `${ASSIGN_LABELS[kind]} assigned`);
      onDone();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex-1 overflow-auto px-4 space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">What is it?</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ASSIGN_KINDS.map((k) => {
              const Icon = KIND_ICONS[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium cursor-pointer transition-colors",
                    kind === k ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-accent",
                  )}
                >
                  <Icon className="size-4 shrink-0" />{ASSIGN_LABELS[k]}
                </button>
              );
            })}
          </div>
          {department && (
            <p className="text-xs text-muted-foreground">
              Creates a tracked work order for {options?.maintenanceDirector?.name ?? "the Maintenance Director"}.
            </p>
          )}
        </fieldset>

        <div className="space-y-1.5">
          <Label htmlFor="qa-resident">Resident{department && <span className="text-muted-foreground font-normal"> (optional)</span>}</Label>
          <SearchableCombobox
            id="qa-resident" options={residentOptions} value={leadId} onChange={setLeadId}
            placeholder="Pick a resident" searchPlaceholder="Search name or unit" recentKey="resident"
            allowClear={department} clearLabel="No resident (common area)"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="qa-title">{department ? "What needs fixing or doing?" : "Task"}</Label>
          <Input id="qa-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140}
            placeholder={department ? "TV won't turn on" : "Help with evening shower"} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="qa-assignee">Assign to</Label>
          <SearchableCombobox
            id="qa-assignee" options={staffOptions} value={assignee} onChange={setAssignee}
            placeholder={department ? `${options?.maintenanceDirector?.name ?? "Maintenance Director"} (default)` : "Pick on-shift staff"}
            searchPlaceholder="Search staff" recentKey="staff" allowClear clearLabel={department ? "Maintenance Director (default)" : "Unassigned"}
          />
        </div>

        {dacsBlocked && picked && (
          <DacsOverrideField id="qa-override" name={picked.label} statusLabel={DACS_LABELS[picked.dacs]}
            canOverride={!!options?.canOverride} value={overrideReason} onChange={setOverrideReason} />
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Priority</Label>
            <div className="flex rounded-lg border p-0.5">
              {PRIORITIES.map((p) => (
                <button key={p.value} type="button" onClick={() => setPriority(p.value)} aria-pressed={priority === p.value}
                  className={cn("flex-1 min-h-9 rounded-md text-xs font-medium cursor-pointer max-md:min-h-11",
                    priority === p.value ? "bg-primary text-primary-foreground" : "hover:bg-accent")}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qa-due">Due{department && <span className="text-muted-foreground font-normal"> (auto)</span>}</Label>
            <Input id="qa-due" type="date" value={dueDate} min={today} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="qa-details">Details <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id="qa-details" rows={3} value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} placeholder="Anything the next person should know" />
        </div>
      </div>
      <SheetFooter className="border-t">
        <Button onClick={submit} disabled={saving || !options || (dacsBlocked && !options.canOverride)} className="h-11 cursor-pointer">
          {saving && <Spinner />}{department ? "Create work order" : "Assign"}
        </Button>
        <Button variant="ghost" asChild className="h-10 cursor-pointer">
          <Link to="/quick-assign" onClick={onDone}><LayoutGrid className="size-4" />Open Staff &amp; Task Board</Link>
        </Button>
      </SheetFooter>
    </>
  );
}

/** One drawer to hand off a resident task, a care item or a department request. */
export default function QuickAssignDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md flex flex-col gap-0">
        <SheetHeader>
          <SheetTitle>Quick Assign</SheetTitle>
          <SheetDescription>Send a task, care item or department request to the right person.</SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so its lists aren't loaded on every page */}
        {open && <Form onDone={() => onOpenChange(false)} />}
      </SheetContent>
    </Sheet>
  );
}
