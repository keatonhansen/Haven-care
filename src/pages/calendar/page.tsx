import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { ChevronLeft, ChevronRight, Plus, CalendarDays, Clock, MapPin, User } from "lucide-react";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  parseISO,
  addHours,
} from "date-fns";
import { cn } from "@/lib/utils.ts";
import { useNavigate } from "react-router-dom";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import RequestRideButton from "@/components/request-ride-button.tsx";
import { APPOINTMENT_TYPE_LABELS, VISIT_TYPE_COLORS } from "@/lib/outside-visits.ts";

const TYPE_COLORS: Record<string, string> = {
  tour: "bg-purple-100 text-purple-700 border-purple-200",
  assessment: "bg-blue-100 text-blue-700 border-blue-200",
  move_in: "bg-green-100 text-green-800 border-green-200",
  family_meeting: "bg-orange-100 text-orange-700 border-orange-200",
  other: "bg-gray-100 text-gray-700 border-gray-200",
  ...VISIT_TYPE_COLORS,
};

// Outside visits show here too, but are booked from Outside Appointments
const TYPE_LABELS: Record<string, string> = APPOINTMENT_TYPE_LABELS;
const CREATE_TYPES = ["tour", "assessment", "move_in", "family_meeting", "other"] as const;

const STATUS_COLORS: Record<string, string> = {
  scheduled: "bg-blue-50 text-blue-600",
  completed: "bg-green-50 text-green-700",
  cancelled: "bg-red-50 text-red-700",
  no_show: "bg-gray-50 text-gray-600",
};

type AppointmentType = "tour" | "assessment" | "move_in" | "family_meeting" | "other";
type AppointmentStatus = "scheduled" | "completed" | "cancelled" | "no_show";

interface FormState {
  title: string;
  type: AppointmentType;
  startDate: string;
  startHour: string;
  startMinute: string;
  endHour: string;
  endMinute: string;
  location: string;
  notes: string;
  leadId: string;
  assignedTo: string;
}

const DEFAULT_FORM: FormState = {
  title: "",
  type: "tour",
  startDate: format(new Date(), "yyyy-MM-dd"),
  startHour: "09",
  startMinute: "00",
  endHour: "10",
  endMinute: "00",
  location: "",
  notes: "",
  leadId: "",
  assignedTo: "",
};

function toISO(date: string, hour: string, minute: string) {
  return new Date(`${date}T${hour}:${minute}:00`).toISOString();
}

function CalendarPage() {
  const navigate = useNavigate();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailAppt, setDetailAppt] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editStatus, setEditStatus] = useState<AppointmentStatus>("scheduled");

  const rangeStart = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 }).toISOString();
  const rangeEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 }).toISOString();

  const appointments = useQuery(api.appointments.listByRange, {
    startTime: rangeStart,
    endTime: rangeEnd,
  });

  const leads = useQuery(api.leads.list, {});
  const users = useQuery(api.users.list);
  const createAppt = useMutation(api.appointments.create);
  const updateAppt = useMutation(api.appointments.update);
  const removeAppt = useMutation(api.appointments.remove);
  const { confirm, ConfirmDialog } = useConfirm();

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

  const apptsByDay = useMemo(() => {
    const map = new Map<string, typeof appointments>();
    if (!appointments) return map;
    for (const a of appointments) {
      const key = format(parseISO(a.startTime), "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return map;
  }, [appointments]);

  const selectedDayAppts = useMemo(() => {
    if (!selectedDay || !appointments) return [];
    return appointments.filter((a) =>
      isSameDay(parseISO(a.startTime), selectedDay),
    );
  }, [selectedDay, appointments]);

  const detailApptData = useMemo(() => {
    if (!detailAppt || !appointments) return null;
    return appointments.find((a) => a._id === detailAppt) ?? null;
  }, [detailAppt, appointments]);

  function openCreate(day?: Date) {
    const date = day ?? new Date();
    setForm({
      ...DEFAULT_FORM,
      startDate: format(date, "yyyy-MM-dd"),
    });
    setCreateOpen(true);
  }

  async function handleSave() {
    if (!form.title) { toast.error("Title is required"); return; }
    setSaving(true);
    try {
      const startTime = toISO(form.startDate, form.startHour, form.startMinute);
      const endTime = toISO(form.startDate, form.endHour, form.endMinute);
      await createAppt({
        title: form.title,
        type: form.type,
        startTime,
        endTime,
        location: form.location || undefined,
        notes: form.notes || undefined,
        leadId: form.leadId ? (form.leadId as Id<"leads">) : undefined,
        assignedTo: form.assignedTo ? (form.assignedTo as Id<"users">) : undefined,
      });
      toast.success("Appointment created");
      setCreateOpen(false);
    } catch {
      toast.error("Failed to create appointment");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateStatus() {
    if (!detailAppt) return;
    try {
      await updateAppt({ id: detailAppt as Id<"appointments">, status: editStatus });
      toast.success("Status updated");
      setEditOpen(false);
    } catch {
      toast.error("Failed to update");
    }
  }

  async function handleDelete() {
    if (!detailAppt) return;
    const ok = await confirm({ title: "Delete this appointment?", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await removeAppt({ id: detailAppt as Id<"appointments"> });
      toast.success("Appointment deleted");
      setDetailAppt(null);
    } catch {
      toast.error("Failed to delete");
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b flex-wrap">
        <div className="flex items-center gap-3">
          <CalendarDays className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Calendar</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="ghost" size="icon" onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-sm font-medium min-w-[110px] sm:min-w-[140px] text-center">
            {format(currentMonth, "MMMM yyyy")}
          </span>
          <Button variant="ghost" size="icon" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button size="sm" onClick={() => openCreate()} className="gap-1.5 sm:ml-2 cursor-pointer">
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">New Appointment</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden flex-col md:flex-row">
        {/* Calendar grid */}
        <div className="flex-1 overflow-auto p-2 sm:p-4">
          {/* Day-of-week headers */}
          <div className="grid grid-cols-7 mb-1">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="text-[10px] sm:text-xs font-medium text-muted-foreground text-center py-1 truncate">
                {d}
              </div>
            ))}
          </div>
          {/* Days */}
          <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden">
            {calendarDays.map((day) => {
              const key = format(day, "yyyy-MM-dd");
              const dayAppts = apptsByDay.get(key) ?? [];
              const isToday = isSameDay(day, new Date());
              const isSelected = selectedDay ? isSameDay(day, selectedDay) : false;
              const isCurrentMonth = isSameMonth(day, currentMonth);
              return (
                <div
                  key={key}
                  onClick={() => setSelectedDay(isSameDay(day, selectedDay ?? new Date(-1)) ? null : day)}
                  className={cn(
                    "bg-background min-h-[56px] sm:min-h-[90px] p-1 sm:p-1.5 cursor-pointer transition-colors hover:bg-muted/50",
                    !isCurrentMonth && "opacity-40",
                    isSelected && "bg-primary/5",
                  )}
                >
                  <div className={cn(
                    "w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-medium mb-1",
                    isToday && "bg-primary text-primary-foreground",
                    !isToday && "text-foreground",
                  )}>
                    {format(day, "d")}
                  </div>
                  <div className="space-y-0.5">
                    {dayAppts.slice(0, 3).map((a) => (
                      <div
                        key={a._id}
                        onClick={(e) => { e.stopPropagation(); setDetailAppt(a._id); }}
                        className={cn(
                          "hidden sm:block text-[10px] leading-tight px-1 py-0.5 rounded truncate cursor-pointer border",
                          TYPE_COLORS[a.type],
                        )}
                      >
                        {format(parseISO(a.startTime), "h:mm a")} {a.title}
                      </div>
                    ))}
                    {dayAppts.length > 0 && (
                      <div className={cn(
                        "text-[9px] sm:hidden text-center",
                        isToday ? "text-primary font-semibold" : "text-muted-foreground",
                      )}>
                        {dayAppts.length} appt{dayAppts.length > 1 ? "s" : ""}
                      </div>
                    )}
                    {dayAppts.length > 3 && (
                      <div className="hidden sm:block text-[10px] text-muted-foreground px-1">
                        +{dayAppts.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Side panel — selected day or upcoming */}
        <div className="w-full md:w-72 border-t md:border-t-0 md:border-l flex flex-col overflow-hidden shrink-0 max-h-64 md:max-h-none">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <span className="text-sm font-medium">
              {selectedDay ? format(selectedDay, "MMM d, yyyy") : "Upcoming"}
            </span>
            {selectedDay && (
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => openCreate(selectedDay)} className="gap-1 cursor-pointer">
                  <Plus className="w-3 h-3" /> Add
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedDay(null)} className="cursor-pointer">
                  Clear
                </Button>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto p-3 space-y-2">
            {(selectedDay ? selectedDayAppts : (appointments ?? []).filter((a) => a.startTime >= new Date().toISOString()).slice(0, 15))
              .map((a) => (
                <div
                  key={a._id}
                  onClick={() => setDetailAppt(a._id)}
                  className="rounded-lg border p-3 cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-sm truncate">{a.title}</span>
                    <Badge variant="secondary" className={cn("text-[10px] shrink-0", TYPE_COLORS[a.type])}>
                      {TYPE_LABELS[a.type]}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground mt-1">
                    <Clock className="w-3 h-3" />
                    {format(parseISO(a.startTime), "h:mm a")} – {format(parseISO(a.endTime), "h:mm a")}
                  </div>
                  {a.leadName && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                      <User className="w-3 h-3" />
                      {a.leadName}
                    </div>
                  )}
                  {a.location && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                      <MapPin className="w-3 h-3" />
                      {a.location}
                    </div>
                  )}
                  <Badge variant="secondary" className={cn("text-[10px] mt-1.5", STATUS_COLORS[a.status])}>
                    {a.status}
                  </Badge>
                </div>
              ))}
            {(selectedDay ? selectedDayAppts : []).length === 0 && selectedDay && (
              <p className="text-sm text-muted-foreground text-center py-4">No appointments this day</p>
            )}
          </div>
        </div>
      </div>

      {/* Create Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New Appointment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Tour – John Smith"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v as AppointmentType }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CREATE_TYPES.map((v) => (
                      <SelectItem key={v} value={v}>{TYPE_LABELS[v]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Start Time</Label>
                <div className="flex gap-1">
                  <Input
                    type="number"
                    min="0" max="23"
                    value={form.startHour}
                    onChange={(e) => setForm((f) => ({ ...f, startHour: e.target.value.padStart(2, "0") }))}
                    className="w-16 text-center"
                  />
                  <span className="self-center">:</span>
                  <Input
                    type="number"
                    min="0" max="59" step="15"
                    value={form.startMinute}
                    onChange={(e) => setForm((f) => ({ ...f, startMinute: e.target.value.padStart(2, "0") }))}
                    className="w-16 text-center"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>End Time</Label>
                <div className="flex gap-1">
                  <Input
                    type="number"
                    min="0" max="23"
                    value={form.endHour}
                    onChange={(e) => setForm((f) => ({ ...f, endHour: e.target.value.padStart(2, "0") }))}
                    className="w-16 text-center"
                  />
                  <span className="self-center">:</span>
                  <Input
                    type="number"
                    min="0" max="59" step="15"
                    value={form.endMinute}
                    onChange={(e) => setForm((f) => ({ ...f, endMinute: e.target.value.padStart(2, "0") }))}
                    className="w-16 text-center"
                  />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Resident / Lead (optional)</Label>
              <Select
                value={form.leadId || "none"}
                onValueChange={(v) => setForm((f) => ({ ...f, leadId: v === "none" ? "" : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select resident..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— None —</SelectItem>
                  {(leads ?? []).map((l) => (
                    <SelectItem key={l._id} value={l._id}>
                      {l.firstName} {l.lastName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Assigned To (optional)</Label>
              <Select
                value={form.assignedTo || "none"}
                onValueChange={(v) => setForm((f) => ({ ...f, assignedTo: v === "none" ? "" : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select staff..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— None —</SelectItem>
                  {(users ?? []).map((u) => (
                    <SelectItem key={u._id} value={u._id}>
                      {u.name ?? u.email ?? "Unknown"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Location (optional)</Label>
              <Input
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                placeholder="e.g. Front lobby, Unit 12"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={2}
                placeholder="Any notes..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="cursor-pointer">Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="cursor-pointer">
              {saving ? "Saving..." : "Create Appointment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail Dialog */}
      {detailApptData && (
        <Dialog open={!!detailAppt} onOpenChange={(o) => { if (!o) setDetailAppt(null); }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{detailApptData.title}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="flex gap-2 flex-wrap">
                <Badge className={cn(TYPE_COLORS[detailApptData.type])}>
                  {TYPE_LABELS[detailApptData.type]}
                </Badge>
                <Badge className={cn(STATUS_COLORS[detailApptData.status])}>
                  {detailApptData.status}
                </Badge>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Clock className="w-4 h-4 text-muted-foreground" />
                <span>
                  {format(parseISO(detailApptData.startTime), "MMM d, yyyy h:mm a")}
                  {" – "}
                  {format(parseISO(detailApptData.endTime), "h:mm a")}
                </span>
              </div>
              {detailApptData.location && (
                <div className="flex items-center gap-2 text-sm">
                  <MapPin className="w-4 h-4 text-muted-foreground" />
                  {detailApptData.location}
                </div>
              )}
              {detailApptData.leadName && (
                <div className="flex items-center gap-2 text-sm">
                  <User className="w-4 h-4 text-muted-foreground" />
                  <button
                    className="text-primary underline cursor-pointer"
                    onClick={() => { navigate(`/leads/${detailApptData.leadId}`); setDetailAppt(null); }}
                  >
                    {detailApptData.leadName}
                  </button>
                </div>
              )}
              {detailApptData.assignedToName && (
                <div className="text-sm text-muted-foreground">Assigned to: {detailApptData.assignedToName}</div>
              )}
              {detailApptData.notes && (
                <p className="text-sm text-muted-foreground border rounded-md p-2">{detailApptData.notes}</p>
              )}
              <RequestRideButton
                appointmentId={detailApptData._id}
                hasResident={!!detailApptData.leadId}
              />
              {/* Quick status update */}
              {!editOpen ? (
                <Button variant="outline" size="sm" onClick={() => { setEditStatus(detailApptData.status as AppointmentStatus); setEditOpen(true); }} className="cursor-pointer">
                  Update Status
                </Button>
              ) : (
                <div className="flex gap-2 items-center">
                  <Select value={editStatus} onValueChange={(v) => setEditStatus(v as AppointmentStatus)}>
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["scheduled", "completed", "cancelled", "no_show"] as AppointmentStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" onClick={handleUpdateStatus} className="cursor-pointer">Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditOpen(false)} className="cursor-pointer">Cancel</Button>
                </div>
              )}
            </div>
            <DialogFooter className="flex justify-between">
              <Button variant="destructive" size="sm" onClick={handleDelete} className="cursor-pointer">Delete</Button>
              <Button variant="ghost" size="sm" onClick={() => setDetailAppt(null)} className="cursor-pointer">Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {ConfirmDialog}
    </div>
  );
}

export default function CalendarPageWrapper() {
  return (
    <Authenticated>
      <CalendarPage />
    </Authenticated>
  );
}
