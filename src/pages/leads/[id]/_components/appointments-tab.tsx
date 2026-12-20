import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { Plus, Clock, MapPin, CalendarDays } from "lucide-react";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { APPOINTMENT_TYPE_LABELS, VISIT_TYPE_COLORS } from "@/lib/outside-visits.ts";
import { isOutsideVisit } from "@/convex/outsideVisitLogic.ts";
import ResidentVisits from "@/components/outside-visits/resident-visits.tsx";
import { useFeatures } from "@/hooks/use-features.ts";

const TYPE_COLORS: Record<string, string> = {
  tour: "bg-purple-100 text-purple-700",
  assessment: "bg-blue-100 text-blue-700",
  move_in: "bg-green-100 text-green-800",
  family_meeting: "bg-orange-100 text-orange-700",
  other: "bg-gray-100 text-gray-700",
  ...VISIT_TYPE_COLORS,
};

const TYPE_LABELS: Record<string, string> = APPOINTMENT_TYPE_LABELS;
const CREATE_TYPES = ["tour", "assessment", "move_in", "family_meeting", "other"] as const;

const STATUS_LABELS: Record<string, string> = {
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No Show",
};

type AppointmentType = "tour" | "assessment" | "move_in" | "family_meeting" | "other";
type AppointmentStatus = "scheduled" | "completed" | "cancelled" | "no_show";

function toISO(date: string, hour: string, minute: string) {
  return new Date(`${date}T${hour}:${minute}:00`).toISOString();
}

interface Props {
  leadId: Id<"leads">;
}

export default function AppointmentsTab({ leadId }: Props) {
  const allAppointments = useQuery(api.appointments.listByLead, { leadId });
  // Outside visits have their own section above
  const appointments = allAppointments?.filter((a) => !isOutsideVisit(a.type));
  const users = useQuery(api.users.list);
  const createAppt = useMutation(api.appointments.create);
  const updateAppt = useMutation(api.appointments.update);
  const removeAppt = useMutation(api.appointments.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const visitsOn = useFeatures().isOn("outside_appointments");

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "",
    type: "tour" as AppointmentType,
    startDate: format(new Date(), "yyyy-MM-dd"),
    startHour: "09",
    startMinute: "00",
    endHour: "10",
    endMinute: "00",
    location: "",
    notes: "",
    assignedTo: "",
  });

  async function handleCreate() {
    if (!form.title.trim()) { toast.error("Title required"); return; }
    setSaving(true);
    try {
      await createAppt({
        leadId,
        title: form.title,
        type: form.type,
        startTime: toISO(form.startDate, form.startHour, form.startMinute),
        endTime: toISO(form.startDate, form.endHour, form.endMinute),
        location: form.location || undefined,
        notes: form.notes || undefined,
        assignedTo: form.assignedTo ? (form.assignedTo as Id<"users">) : undefined,
      });
      toast.success("Appointment scheduled");
      setOpen(false);
    } catch {
      toast.error("Failed to schedule");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(id: Id<"appointments">, status: AppointmentStatus) {
    try {
      await updateAppt({ id, status });
      toast.success("Status updated");
    } catch {
      toast.error("Failed to update");
    }
  }

  async function handleDelete(id: Id<"appointments">) {
    const ok = await confirm({ title: "Delete this appointment?", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await removeAppt({ id });
      toast.success("Deleted");
    } catch {
      toast.error("Failed to delete");
    }
  }

  return (
    <div className="space-y-6">
      {visitsOn && <ResidentVisits leadId={leadId} />}
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Other appointments</h3>
        <Button size="sm" onClick={() => setOpen(true)} className="gap-1.5 cursor-pointer">
          <Plus className="w-3.5 h-3.5" /> Schedule
        </Button>
      </div>

      {appointments === undefined && <Skeleton className="h-20 w-full" />}
      {appointments?.length === 0 && (
        <div className="text-center py-8 text-sm text-muted-foreground border rounded-lg">
          <CalendarDays className="w-8 h-8 mx-auto mb-2 opacity-30" />
          No appointments scheduled yet.
        </div>
      )}
      {appointments?.map((a) => (
        <div key={a._id} className="border rounded-lg p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm truncate">{a.title}</p>
              <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                <Clock className="w-3 h-3" />
                {format(parseISO(a.startTime), "MMM d, yyyy h:mm a")} – {format(parseISO(a.endTime), "h:mm a")}
              </div>
              {a.location && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="w-3 h-3" /> {a.location}
                </div>
              )}
              {a.assignedToName && (
                <p className="text-xs text-muted-foreground">Assigned: {a.assignedToName}</p>
              )}
            </div>
            <Badge className={cn("text-[10px] shrink-0", TYPE_COLORS[a.type])}>
              {TYPE_LABELS[a.type]}
            </Badge>
          </div>
          {a.notes && <p className="text-xs text-muted-foreground border-t pt-1">{a.notes}</p>}
          <div className="flex items-center gap-2 pt-1">
            <Select
              value={a.status}
              onValueChange={(v) => handleStatusChange(a._id as Id<"appointments">, v as AppointmentStatus)}
            >
              <SelectTrigger className="h-7 text-xs w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["scheduled", "completed", "cancelled", "no_show"] as AppointmentStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive h-7 text-xs cursor-pointer"
              onClick={() => handleDelete(a._id as Id<"appointments">)}
            >
              Delete
            </Button>
          </div>
        </div>
      ))}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Schedule Appointment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. Tour" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v as AppointmentType }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CREATE_TYPES.map((v) => (
                      <SelectItem key={v} value={v}>{TYPE_LABELS[v]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Start</Label>
                <div className="flex gap-1">
                  <Input type="number" min="0" max="23" value={form.startHour} onChange={(e) => setForm((f) => ({ ...f, startHour: e.target.value.padStart(2, "0") }))} className="w-16 text-center" />
                  <span className="self-center">:</span>
                  <Input type="number" min="0" max="59" step="15" value={form.startMinute} onChange={(e) => setForm((f) => ({ ...f, startMinute: e.target.value.padStart(2, "0") }))} className="w-16 text-center" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>End</Label>
                <div className="flex gap-1">
                  <Input type="number" min="0" max="23" value={form.endHour} onChange={(e) => setForm((f) => ({ ...f, endHour: e.target.value.padStart(2, "0") }))} className="w-16 text-center" />
                  <span className="self-center">:</span>
                  <Input type="number" min="0" max="59" step="15" value={form.endMinute} onChange={(e) => setForm((f) => ({ ...f, endMinute: e.target.value.padStart(2, "0") }))} className="w-16 text-center" />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Assigned To (optional)</Label>
              <Select value={form.assignedTo || "none"} onValueChange={(v) => setForm((f) => ({ ...f, assignedTo: v === "none" ? "" : v }))}>
                <SelectTrigger><SelectValue placeholder="Select staff..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— None —</SelectItem>
                  {(users ?? []).map((u) => (
                    <SelectItem key={u._id} value={u._id}>{u.name ?? u.email ?? "Unknown"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Location (optional)</Label>
              <Input value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} placeholder="e.g. Front lobby" />
            </div>
            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} className="cursor-pointer">Cancel</Button>
            <Button onClick={handleCreate} disabled={saving} className="cursor-pointer">
              {saving ? "Scheduling..." : "Schedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {ConfirmDialog}
    </div>
    </div>
  );
}
