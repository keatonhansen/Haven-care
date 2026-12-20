import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { MessageSquareWarning, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dayLabel } from "../_lib/format.ts";

type Grievance = Doc<"grievances">;
const CATEGORIES: Record<Grievance["category"], string> = {
  care: "Care", staff: "Staff", dining: "Dining", housekeeping: "Housekeeping",
  billing: "Billing", rights: "Resident rights", safety: "Safety", other: "Other",
};
const RELATIONS: Record<Grievance["filedByRelation"], string> = { resident: "Resident", family: "Family", staff: "Staff", other: "Other" };
const STATUS: Record<Grievance["status"], { label: string; className: string }> = {
  open: { label: "Open", className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400" },
  investigating: { label: "Investigating", className: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400" },
  resolved: { label: "Resolved", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400" },
};

function NewGrievance({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const residents = useQuery(api.leads.list, { stage: "moved_in", locationId });
  const create = useMutation(api.grievances.create);
  const [leadId, setLeadId] = useState("none");
  const [filedByName, setFiledBy] = useState("");
  const [relation, setRelation] = useState<Grievance["filedByRelation"]>("resident");
  const [category, setCategory] = useState<Grievance["category"]>("care");
  const [receivedDate, setReceived] = useState(todayLocal());
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await create({
        locationId, leadId: leadId === "none" ? undefined : (leadId as Id<"leads">),
        filedByName, filedByRelation: relation, category, receivedDate, description,
      });
      toast.success("Grievance logged");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Could not log the grievance"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Log a grievance</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Resident it concerns</Label>
            <Select value={leadId} onValueChange={setLeadId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not about one resident</SelectItem>
                {(residents ?? []).map((r) => <SelectItem key={r._id} value={r._id}>{r.firstName} {r.lastName}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="fb">Raised by</Label><Input id="fb" value={filedByName} onChange={(e) => setFiledBy(e.target.value)} placeholder="John Smith" /></div>
            <div className="space-y-1">
              <Label>Who they are</Label>
              <Select value={relation} onValueChange={(v) => setRelation(v as Grievance["filedByRelation"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(RELATIONS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Grievance["category"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CATEGORIES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label htmlFor="rd">Date received</Label><Input id="rd" type="date" max={todayLocal()} value={receivedDate} onChange={(e) => setReceived(e.target.value)} /></div>
          </div>
          <div className="space-y-1"><Label htmlFor="gd">What is the concern?</Label><Textarea id="gd" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the grievance in their words" /></div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Log grievance</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GrievanceCard({ g }: { g: Grievance & { dueDate: string; overdue: boolean } }) {
  const update = useMutation(api.grievances.updateStatus);
  const [resolution, setResolution] = useState("");
  const [resolving, setResolving] = useState(false);
  const [busy, setBusy] = useState(false);
  const move = async (status: Grievance["status"]) => {
    setBusy(true);
    try {
      await update({ id: g._id, status, resolution: status === "resolved" ? resolution : undefined });
      toast.success(status === "resolved" ? "Grievance resolved" : "Grievance updated");
      setResolving(false);
    } catch (e) {
      toast.error(errorText(e, "Could not update"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className={cn("py-4", g.overdue && "border-red-300 dark:border-red-800")}>
      <CardContent className="px-4 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-sm">{CATEGORIES[g.category]}</span>
          <Badge className={cn("text-xs", STATUS[g.status].className)}>{STATUS[g.status].label}</Badge>
          {g.overdue && <Badge variant="destructive" className="text-xs">Response overdue</Badge>}
          <span className="ml-auto text-xs text-muted-foreground">Received {dayLabel(g.receivedDate)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          From {g.filedByName} ({RELATIONS[g.filedByRelation].toLowerCase()}){g.residentName ? ` · about ${g.residentName}` : ""} · logged by {g.createdByName}
        </p>
        <p className="text-sm whitespace-pre-wrap">{g.description}</p>
        {g.status === "resolved" ? (
          <div className="rounded-md bg-muted/60 px-3 py-2 text-sm">
            <span className="text-xs font-medium text-muted-foreground">Resolution · {g.resolvedByName}: </span>{g.resolution}
          </div>
        ) : resolving ? (
          <div className="space-y-2">
            <Textarea rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="What was done, and was the person satisfied?" />
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="ghost" onClick={() => setResolving(false)} className="cursor-pointer">Cancel</Button>
              <Button size="sm" onClick={() => move("resolved")} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Mark resolved</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 items-center">
            {g.status === "open" && <Button size="sm" variant="secondary" onClick={() => move("investigating")} disabled={busy} className="cursor-pointer">Start investigating</Button>}
            <Button size="sm" onClick={() => setResolving(true)} className="cursor-pointer">Resolve</Button>
            <span className="text-xs text-muted-foreground">Respond by {dayLabel(g.dueDate)}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function GrievanceLog({ locationId }: { locationId: Id<"locations"> }) {
  const rows = useQuery(api.grievances.list, { locationId });
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"active" | "all">("active");
  const shown = (rows ?? []).filter((g) => filter === "all" || g.status !== "resolved");
  const addButton = <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log grievance</Button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select value={filter} onValueChange={(v) => setFilter(v as "active" | "all")}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Not resolved</SelectItem>
            <SelectItem value="all">All grievances</SelectItem>
          </SelectContent>
        </Select>
        {addButton}
      </div>
      <p className="text-xs text-muted-foreground">Goal: respond within 7 days. Unresolved grievances are reviewed at the quarterly QA committee meeting.</p>
      {rows === undefined ? (
        <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
      ) : shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><MessageSquareWarning /></EmptyMedia>
            <EmptyTitle>{filter === "active" && (rows?.length ?? 0) > 0 ? "Every grievance is resolved" : "No grievances logged"}</EmptyTitle>
            <EmptyDescription>Log complaints from residents, families or staff and track them to resolution.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">{shown.map((g) => <GrievanceCard key={g._id} g={g} />)}</div>
      )}
      {adding && <NewGrievance locationId={locationId} onClose={() => setAdding(false)} />}
    </div>
  );
}
