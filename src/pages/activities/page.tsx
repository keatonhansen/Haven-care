import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import {
  format, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths,
  parseISO, startOfWeek as sow, addDays, isToday,
} from "date-fns";
import {
  ChevronLeft, ChevronRight, Plus, CalendarDays, Clock, MapPin,
  Users, CheckCircle2, XCircle, MinusCircle, Edit, Trash2,
  Activity, BarChart3, Palette,
} from "lucide-react";
import PrintStudio from "./_components/print-studio.tsx";
import { cn } from "@/lib/utils.ts";
import NameAvatar from "@/components/name-avatar.tsx";
import { motion } from "motion/react";

// ─── Constants ────────────────────────────────────────────────────────────────

const EVENT_TYPES = [
  "activity", "outing", "entertainment", "therapy",
  "exercise", "dining", "social", "educational", "other",
] as const;
type EventType = typeof EVENT_TYPES[number];

const TYPE_LABELS: Record<EventType, string> = {
  activity: "Activity",
  outing: "Outing",
  entertainment: "Entertainment",
  therapy: "Therapy",
  exercise: "Exercise",
  dining: "Dining",
  social: "Social",
  educational: "Educational",
  other: "Other",
};

const TYPE_COLORS: Record<EventType, string> = {
  activity: "bg-blue-100 text-blue-700 border-blue-200",
  outing: "bg-green-100 text-green-800 border-green-200",
  entertainment: "bg-purple-100 text-purple-700 border-purple-200",
  therapy: "bg-rose-100 text-rose-700 border-rose-200",
  exercise: "bg-orange-100 text-orange-700 border-orange-200",
  dining: "bg-amber-100 text-amber-700 border-amber-200",
  social: "bg-teal-100 text-teal-700 border-teal-200",
  educational: "bg-indigo-100 text-indigo-700 border-indigo-200",
  other: "bg-gray-100 text-gray-700 border-gray-200",
};

type EnrollStatus = "enrolled" | "attended" | "absent" | "cancelled";

const ENROLL_STATUS_CONFIG: Record<EnrollStatus, { label: string; icon: React.ReactNode; color: string }> = {
  enrolled: { label: "Enrolled", icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "text-blue-600" },
  attended: { label: "Attended", icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "text-green-700" },
  absent: { label: "Absent", icon: <MinusCircle className="w-3.5 h-3.5" />, color: "text-amber-700" },
  cancelled: { label: "Cancelled", icon: <XCircle className="w-3.5 h-3.5" />, color: "text-red-700" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toISO(date: string, hour: string, minute: string) {
  return new Date(`${date}T${hour.padStart(2, "0")}:${minute.padStart(2, "0")}:00`).toISOString();
}

interface EventFormState {
  title: string;
  description: string;
  eventType: EventType;
  startDate: string;
  startHour: string;
  startMinute: string;
  endHour: string;
  endMinute: string;
  location: string;
  maxCapacity: string;
  isRecurring: boolean;
  recurrenceRule: string;
  notes: string;
}

const DEFAULT_FORM: EventFormState = {
  title: "",
  description: "",
  eventType: "activity",
  startDate: format(new Date(), "yyyy-MM-dd"),
  startHour: "10",
  startMinute: "00",
  endHour: "11",
  endMinute: "00",
  location: "",
  maxCapacity: "",
  isRecurring: false,
  recurrenceRule: "",
  notes: "",
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function EventFormDialog({
  open,
  onClose,
  initialDate,
  editEvent,
}: {
  open: boolean;
  onClose: () => void;
  initialDate?: Date;
  editEvent?: {
    _id: Id<"community_events">;
    title: string;
    description?: string;
    eventType: EventType;
    startTime: string;
    endTime: string;
    location?: string;
    maxCapacity?: number;
    isRecurring?: boolean;
    recurrenceRule?: string;
    notes?: string;
  } | null;
}) {
  const createEvent = useMutation(api.communityEvents.create);
  const updateEvent = useMutation(api.communityEvents.update);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<EventFormState>(() => {
    if (editEvent) {
      const start = parseISO(editEvent.startTime);
      const end = parseISO(editEvent.endTime);
      return {
        title: editEvent.title,
        description: editEvent.description ?? "",
        eventType: editEvent.eventType,
        startDate: format(start, "yyyy-MM-dd"),
        startHour: format(start, "HH"),
        startMinute: format(start, "mm"),
        endHour: format(end, "HH"),
        endMinute: format(end, "mm"),
        location: editEvent.location ?? "",
        maxCapacity: editEvent.maxCapacity?.toString() ?? "",
        isRecurring: editEvent.isRecurring ?? false,
        recurrenceRule: editEvent.recurrenceRule ?? "",
        notes: editEvent.notes ?? "",
      };
    }
    return {
      ...DEFAULT_FORM,
      startDate: initialDate ? format(initialDate, "yyyy-MM-dd") : DEFAULT_FORM.startDate,
    };
  });

  const f = (patch: Partial<EventFormState>) => setForm((s) => ({ ...s, ...patch }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast.error("Title is required"); return; }
    setSaving(true);
    try {
      const startTime = toISO(form.startDate, form.startHour, form.startMinute);
      const endTime = toISO(form.startDate, form.endHour, form.endMinute);
      const payload = {
        title: form.title.trim(),
        description: form.description || undefined,
        eventType: form.eventType,
        startTime,
        endTime,
        location: form.location || undefined,
        maxCapacity: form.maxCapacity ? Number(form.maxCapacity) : undefined,
        isRecurring: form.isRecurring || undefined,
        recurrenceRule: form.recurrenceRule || undefined,
        notes: form.notes || undefined,
      };
      if (editEvent) {
        await updateEvent({ id: editEvent._id, ...payload });
        toast.success("Event updated");
      } else {
        await createEvent(payload);
        toast.success("Event created");
      }
      onClose();
    } catch {
      toast.error("Failed to save event");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editEvent ? "Edit Event" : "New Community Event"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Title *</Label>
            <Input value={form.title} onChange={(e) => f({ title: e.target.value })} placeholder="e.g. Morning Yoga, Movie Night" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Event Type</Label>
              <Select value={form.eventType} onValueChange={(v) => f({ eventType: v as EventType })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EVENT_TYPES.map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={form.startDate} onChange={(e) => f({ startDate: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Start Time</Label>
              <div className="flex gap-1 items-center">
                <Input type="number" min="0" max="23" value={form.startHour} onChange={(e) => f({ startHour: e.target.value })} className="w-16 text-center" />
                <span>:</span>
                <Input type="number" min="0" max="59" step="15" value={form.startMinute} onChange={(e) => f({ startMinute: e.target.value })} className="w-16 text-center" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>End Time</Label>
              <div className="flex gap-1 items-center">
                <Input type="number" min="0" max="23" value={form.endHour} onChange={(e) => f({ endHour: e.target.value })} className="w-16 text-center" />
                <span>:</span>
                <Input type="number" min="0" max="59" step="15" value={form.endMinute} onChange={(e) => f({ endMinute: e.target.value })} className="w-16 text-center" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Location (optional)</Label>
              <Input value={form.location} onChange={(e) => f({ location: e.target.value })} placeholder="e.g. Dining Room, Patio" />
            </div>
            <div className="space-y-1.5">
              <Label>Max Capacity (optional)</Label>
              <Input type="number" min="1" value={form.maxCapacity} onChange={(e) => f({ maxCapacity: e.target.value })} placeholder="e.g. 20" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Description (optional)</Label>
            <Textarea value={form.description} onChange={(e) => f({ description: e.target.value })} rows={2} placeholder="Brief description of the event..." />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="recurring"
              checked={form.isRecurring}
              onChange={(e) => f({ isRecurring: e.target.checked })}
              className="rounded"
            />
            <Label htmlFor="recurring" className="cursor-pointer">Recurring event</Label>
          </div>
          {form.isRecurring && (
            <div className="space-y-1.5">
              <Label>Recurrence Rule</Label>
              <Input value={form.recurrenceRule} onChange={(e) => f({ recurrenceRule: e.target.value })} placeholder="e.g. Weekly on Mondays at 10am" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Textarea value={form.notes} onChange={(e) => f({ notes: e.target.value })} rows={2} placeholder="Any additional notes..." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : editEvent ? "Update Event" : "Create Event"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EnrollmentDialog({
  event,
  onClose,
}: {
  event: {
    _id: Id<"community_events">;
    title: string;
    maxCapacity?: number;
  };
  onClose: () => void;
}) {
  const enrollments = useQuery(api.communityEvents.getEnrollments, { eventId: event._id });
  const leads = useQuery(api.leads.list, {});
  const enrollMutation = useMutation(api.communityEvents.enroll);
  const updateEnrollment = useMutation(api.communityEvents.updateEnrollment);
  const unenroll = useMutation(api.communityEvents.unenroll);

  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [enrolling, setEnrolling] = useState(false);

  const enrolledLeadIds = new Set(
    (enrollments ?? [])
      .filter((e) => e.enrollment.status !== "cancelled")
      .map((e) => e.resident?._id)
      .filter(Boolean)
  );

  const availableLeads = (leads ?? []).filter((l) => !enrolledLeadIds.has(l._id));

  const handleEnroll = async () => {
    if (!selectedLeadId) return;
    setEnrolling(true);
    try {
      await enrollMutation({ eventId: event._id, leadId: selectedLeadId as Id<"leads"> });
      setSelectedLeadId("");
      toast.success("Resident enrolled");
    } catch {
      toast.error("Failed to enroll resident");
    } finally {
      setEnrolling(false);
    }
  };

  const handleStatusChange = async (enrollId: Id<"event_enrollments">, status: EnrollStatus) => {
    try {
      await updateEnrollment({ id: enrollId, status });
      toast.success("Attendance updated");
    } catch {
      toast.error("Failed to update");
    }
  };

  const handleUnenroll = async (enrollId: Id<"event_enrollments">) => {
    try {
      await unenroll({ id: enrollId });
      toast.success("Enrollment cancelled");
    } catch {
      toast.error("Failed to unenroll");
    }
  };

  const activeEnrollments = (enrollments ?? []).filter((e) => e.enrollment.status !== "cancelled");

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Enrollment — {event.title}
          </DialogTitle>
        </DialogHeader>

        {/* Enroll new resident */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{activeEnrollments.length} enrolled</span>
            {event.maxCapacity && <span>/ {event.maxCapacity} max</span>}
          </div>
          <div className="flex gap-2">
            <Select value={selectedLeadId || "none"} onValueChange={(v) => setSelectedLeadId(v === "none" ? "" : v)}>
              <SelectTrigger className="flex-1">
                <SelectValue placeholder="Select a resident to enroll..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Select resident —</SelectItem>
                {availableLeads.map((l) => (
                  <SelectItem key={l._id} value={l._id}>{l.firstName} {l.lastName}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={handleEnroll} disabled={!selectedLeadId || enrolling} size="sm">
              Enroll
            </Button>
          </div>
        </div>

        {/* Enrollment list */}
        <div className="space-y-2 mt-2">
          {enrollments === undefined ? (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)
          ) : activeEnrollments.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No residents enrolled yet.</p>
          ) : (
            activeEnrollments.map(({ enrollment, resident }) => (
              <div key={enrollment._id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-card">
                <div className="flex items-center gap-2 min-w-0">
                  <NameAvatar name={resident ? `${resident.firstName} ${resident.lastName}` : undefined} className="size-7 text-[11px]" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {resident ? `${resident.firstName} ${resident.lastName}` : "Unknown"}
                    </p>
                    {resident?.unitNumber && <p className="text-xs text-muted-foreground">Room {resident.unitNumber}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Select
                    value={enrollment.status}
                    onValueChange={(v) => handleStatusChange(enrollment._id, v as EnrollStatus)}
                  >
                    <SelectTrigger className="h-7 text-xs w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["enrolled", "attended", "absent"] as EnrollStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>{ENROLL_STATUS_CONFIG[s].label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => handleUnenroll(enrollment._id)}>
                    <XCircle className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Calendar Grid ────────────────────────────────────────────────────────────

function MonthView({
  currentMonth,
  events,
  onDayClick,
  onEventClick,
}: {
  currentMonth: Date;
  events: { _id: Id<"community_events">; title: string; eventType: EventType; startTime: string; cancelledAt?: string }[];
  onDayClick: (d: Date) => void;
  onEventClick: (id: Id<"community_events">) => void;
}) {
  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, typeof events>();
    for (const e of events) {
      const key = format(parseISO(e.startTime), "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return map;
  }, [events]);

  return (
    <div>
      <div className="grid grid-cols-7 mb-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="text-[10px] sm:text-xs font-medium text-muted-foreground text-center py-1 truncate">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden">
        {calendarDays.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const dayEvents = eventsByDay.get(key) ?? [];
          const todayDay = isToday(day);
          const inMonth = isSameMonth(day, currentMonth);
          return (
            <div
              key={key}
              onClick={() => onDayClick(day)}
              className={cn(
                "bg-background min-h-[56px] sm:min-h-[90px] p-1 sm:p-1.5 cursor-pointer transition-colors hover:bg-muted/40",
                !inMonth && "opacity-40",
              )}
            >
              <div className={cn(
                "w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-medium mb-1",
                todayDay ? "bg-primary text-primary-foreground" : "text-foreground",
              )}>
                {format(day, "d")}
              </div>
              <div className="space-y-0.5">
                {dayEvents.slice(0, 3).map((e) => (
                  <div
                    key={e._id}
                    onClick={(ev) => { ev.stopPropagation(); onEventClick(e._id); }}
                    className={cn(
                      "hidden sm:block text-[10px] leading-tight px-1 py-0.5 rounded truncate cursor-pointer border",
                      e.cancelledAt ? "opacity-40 line-through" : "",
                      TYPE_COLORS[e.eventType],
                    )}
                  >
                    {format(parseISO(e.startTime), "h:mm")} {e.title}
                  </div>
                ))}
                {dayEvents.length > 0 && (
                  <div className={cn(
                    "text-[9px] sm:hidden text-center",
                    todayDay ? "text-primary font-semibold" : "text-muted-foreground",
                  )}>
                    {dayEvents.length}
                  </div>
                )}
                {dayEvents.length > 3 && (
                  <div className="hidden sm:block text-[10px] text-muted-foreground px-1">+{dayEvents.length - 3} more</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeekView({
  currentWeek,
  events,
  onEventClick,
}: {
  currentWeek: Date;
  events: { _id: Id<"community_events">; title: string; eventType: EventType; startTime: string; endTime: string; location?: string; cancelledAt?: string }[];
  onEventClick: (id: Id<"community_events">) => void;
}) {
  const days = useMemo(() => {
    const start = sow(currentWeek, { weekStartsOn: 0 });
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [currentWeek]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, typeof events>();
    for (const e of events) {
      const key = format(parseISO(e.startTime), "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return map;
  }, [events]);

  return (
    <div className="overflow-x-auto">
      <div className="grid grid-cols-7 gap-px bg-border rounded-lg overflow-hidden min-w-[640px] sm:min-w-0">
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const dayEvents = eventsByDay.get(key) ?? [];
          const todayDay = isToday(day);
          return (
            <div key={key} className="bg-background min-h-[200px] p-2">
              <div className={cn(
                "text-xs font-medium mb-2 flex items-center gap-1",
                todayDay ? "text-primary" : "text-muted-foreground",
              )}>
                <span>{format(day, "EEE")}</span>
                <span className={cn("w-5 h-5 rounded-full flex items-center justify-center", todayDay && "bg-primary text-primary-foreground")}>
                  {format(day, "d")}
                </span>
              </div>
              <div className="space-y-1">
                {dayEvents.map((e) => (
                  <div
                    key={e._id}
                    onClick={() => onEventClick(e._id)}
                    className={cn(
                      "text-[11px] p-1.5 rounded border cursor-pointer hover:opacity-80 transition-opacity truncate",
                      e.cancelledAt ? "opacity-40 line-through" : "",
                      TYPE_COLORS[e.eventType],
                  )}
                >
                  <div className="font-medium truncate">{e.title}</div>
                  <div className="opacity-70">{format(parseISO(e.startTime), "h:mm a")}</div>
                  {e.location && <div className="opacity-70 truncate">{e.location}</div>}
                </div>
              ))}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

// ─── Event Detail Panel ───────────────────────────────────────────────────────

function EventDetailPanel({
  eventId,
  onClose,
  onEdit,
  onEnroll,
}: {
  eventId: Id<"community_events">;
  onClose: () => void;
  onEdit: () => void;
  onEnroll: () => void;
}) {
  const event = useQuery(api.communityEvents.get, { id: eventId });
  const enrollments = useQuery(api.communityEvents.getEnrollments, { eventId });
  const cancelEvent = useMutation(api.communityEvents.cancel);
  const removeEvent = useMutation(api.communityEvents.remove);
  const { confirm, ConfirmDialog } = useConfirm();

  if (!event) return <div className="p-4"><Skeleton className="h-40 w-full" /></div>;

  const activeEnrollments = (enrollments ?? []).filter((e) => e.enrollment.status !== "cancelled");
  const attended = (enrollments ?? []).filter((e) => e.enrollment.status === "attended").length;

  const handleCancel = async () => {
    const ok = await confirm({ title: "Mark this event as cancelled?" });
    if (!ok) return;
    try {
      await cancelEvent({ id: eventId });
      toast.success("Event cancelled");
      onClose();
    } catch { toast.error("Failed to cancel"); }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: "Permanently delete this event?",
      description: "This will also delete all enrollments. This cannot be undone.",
      destructive: true,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await removeEvent({ id: eventId });
      toast.success("Event deleted");
      onClose();
    } catch { toast.error("Failed to delete"); }
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      className="h-full flex flex-col"
    >
      <div className="px-4 py-3 border-b flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm truncate">{event.title}</h3>
        <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0">✕</Button>
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {/* Type + status badges */}
        <div className="flex gap-2 flex-wrap">
          <Badge className={cn("text-xs", TYPE_COLORS[event.eventType as EventType])}>
            {TYPE_LABELS[event.eventType as EventType]}
          </Badge>
          {event.cancelledAt && <Badge variant="destructive" className="text-xs">Cancelled</Badge>}
        </div>
        {/* Time */}
        <div className="flex items-start gap-2 text-sm">
          <Clock className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
          <div>
            <div>{format(parseISO(event.startTime), "EEEE, MMMM d, yyyy")}</div>
            <div className="text-muted-foreground">{format(parseISO(event.startTime), "h:mm a")} – {format(parseISO(event.endTime), "h:mm a")}</div>
          </div>
        </div>
        {event.location && (
          <div className="flex items-center gap-2 text-sm">
            <MapPin className="w-4 h-4 text-muted-foreground" />
            {event.location}
          </div>
        )}
        {event.description && (
          <p className="text-sm text-muted-foreground">{event.description}</p>
        )}
        {event.isRecurring && event.recurrenceRule && (
          <div className="text-xs text-muted-foreground italic">{event.recurrenceRule}</div>
        )}
        {/* Enrollment stats */}
        <div className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />Enrollment
            </span>
            <Button size="sm" variant="secondary" onClick={onEnroll} className="h-7 text-xs gap-1">
              <Plus className="w-3 h-3" />Manage
            </Button>
          </div>
          <div className="flex gap-4 text-sm">
            <div className="text-center">
              <div className="text-lg font-bold">{activeEnrollments.length}</div>
              <div className="text-xs text-muted-foreground">Enrolled</div>
            </div>
            {event.maxCapacity && (
              <div className="text-center">
                <div className="text-lg font-bold">{event.maxCapacity}</div>
                <div className="text-xs text-muted-foreground">Capacity</div>
              </div>
            )}
            <div className="text-center">
              <div className="text-lg font-bold text-green-700">{attended}</div>
              <div className="text-xs text-muted-foreground">Attended</div>
            </div>
          </div>
          {activeEnrollments.length > 0 && (
            <div className="space-y-1 mt-1">
              {activeEnrollments.slice(0, 5).map(({ enrollment, resident }) => (
                <div key={enrollment._id} className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    {resident ? `${resident.firstName} ${resident.lastName}` : "Unknown"}
                  </span>
                  <span className={cn("font-medium", ENROLL_STATUS_CONFIG[enrollment.status].color)}>
                    {ENROLL_STATUS_CONFIG[enrollment.status].label}
                  </span>
                </div>
              ))}
              {activeEnrollments.length > 5 && (
                <p className="text-xs text-muted-foreground">+{activeEnrollments.length - 5} more</p>
              )}
            </div>
          )}
        </div>
        {event.notes && (
          <p className="text-xs text-muted-foreground border rounded-md p-2">{event.notes}</p>
        )}
      </div>
      {/* Actions */}
      <div className="px-4 py-3 border-t space-y-2 shrink-0">
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onEdit} className="flex-1 gap-1">
            <Edit className="w-3.5 h-3.5" />Edit
          </Button>
          {!event.cancelledAt && (
            <Button size="sm" variant="ghost" onClick={handleCancel} className="flex-1">Cancel</Button>
          )}
        </div>
        <Button size="sm" variant="destructive" onClick={handleDelete} className="w-full gap-1">
          <Trash2 className="w-3.5 h-3.5" />Delete
        </Button>
      </div>
      {ConfirmDialog}
    </motion.div>
  );
}

// ─── Stats Bar ────────────────────────────────────────────────────────────────

function StatsBar({ year, month }: { year: number; month: number }) {
  const stats = useQuery(api.communityEvents.monthStats, { year, month });
  if (!stats) return null;
  return (
    <div className="flex gap-4 px-4 sm:px-6 py-2.5 border-b bg-muted/30 text-sm flex-wrap">
      <div className="flex items-center gap-1.5">
        <Activity className="w-3.5 h-3.5 text-primary" />
        <span className="font-medium">{stats.totalEvents}</span>
        <span className="text-muted-foreground">events this month</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Users className="w-3.5 h-3.5 text-blue-600" />
        <span className="font-medium">{stats.totalEnrollments}</span>
        <span className="text-muted-foreground">enrollments</span>
      </div>
      <div className="flex items-center gap-1.5">
        <BarChart3 className="w-3.5 h-3.5 text-green-700" />
        <span className="font-medium">{stats.attendanceRate}%</span>
        <span className="text-muted-foreground">attendance rate</span>
      </div>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

function ActivitiesCalendarInner() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<"month" | "week">("month");
  const [selectedEventId, setSelectedEventId] = useState<Id<"community_events"> | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDate, setCreateDate] = useState<Date | undefined>();
  const [editEvent, setEditEvent] = useState<Parameters<typeof EventFormDialog>[0]["editEvent"]>(null);
  const [enrollEventId, setEnrollEventId] = useState<Id<"community_events"> | null>(null);
  const [studioOpen, setStudioOpen] = useState(() => new URLSearchParams(window.location.search).get("design") === "1");

  const rangeStart = view === "month"
    ? startOfWeek(startOfMonth(currentDate), { weekStartsOn: 0 }).toISOString()
    : sow(currentDate, { weekStartsOn: 0 }).toISOString();
  const rangeEnd = view === "month"
    ? endOfWeek(endOfMonth(currentDate), { weekStartsOn: 0 }).toISOString()
    : endOfWeek(currentDate, { weekStartsOn: 0 }).toISOString();

  const events = useQuery(api.communityEvents.listByRange, { startTime: rangeStart, endTime: rangeEnd });
  const selectedEvent = useQuery(api.communityEvents.get, selectedEventId ? { id: selectedEventId } : "skip");

  const nav = view === "month"
    ? { prev: () => setCurrentDate(subMonths(currentDate, 1)), next: () => setCurrentDate(addMonths(currentDate, 1)) }
    : { prev: () => setCurrentDate(addDays(currentDate, -7)), next: () => setCurrentDate(addDays(currentDate, 7)) };

  const periodLabel = view === "month"
    ? format(currentDate, "MMMM yyyy")
    : `${format(sow(currentDate, { weekStartsOn: 0 }), "MMM d")} – ${format(endOfWeek(currentDate, { weekStartsOn: 0 }), "MMM d, yyyy")}`;

  const handleDayClick = (d: Date) => {
    setCreateDate(d);
    setCreateOpen(true);
  };

  const handleEditEvent = () => {
    if (!selectedEvent) return;
    setEditEvent(selectedEvent as Parameters<typeof EventFormDialog>[0]["editEvent"]);
    setSelectedEventId(null);
    setCreateOpen(true);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b flex-wrap">
        <div className="flex items-center gap-3">
          <Activity className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-semibold">Activities & Events</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Tabs value={view} onValueChange={(v) => setView(v as "month" | "week")}>
            <TabsList className="h-8">
              <TabsTrigger value="month" className="text-xs px-3">Month</TabsTrigger>
              <TabsTrigger value="week" className="text-xs px-3">Week</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="ghost" size="icon" onClick={nav.prev}><ChevronLeft className="w-4 h-4" /></Button>
          <span className="text-sm font-medium min-w-[110px] sm:min-w-[160px] text-center">{periodLabel}</span>
          <Button variant="ghost" size="icon" onClick={nav.next}><ChevronRight className="w-4 h-4" /></Button>
          <Button size="sm" variant="secondary" onClick={() => setStudioOpen(true)} className="gap-1.5 cursor-pointer">
            <Palette className="w-4 h-4" /><span className="hidden sm:inline">Design & print</span>
          </Button>
          <Button size="sm" onClick={() => { setEditEvent(null); setCreateDate(undefined); setCreateOpen(true); }} className="gap-1.5 sm:ml-2">
            <Plus className="w-4 h-4" /><span className="hidden sm:inline">New Event</span>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <StatsBar year={currentDate.getFullYear()} month={currentDate.getMonth() + 1} />

      <div className="flex flex-1 overflow-hidden flex-col md:flex-row">
        {/* Calendar */}
        <div className="flex-1 overflow-auto p-2 sm:p-4">
          {events === undefined ? (
            <Skeleton className="h-[500px] w-full" />
          ) : view === "month" ? (
            <MonthView
              currentMonth={currentDate}
              events={events as Parameters<typeof MonthView>[0]["events"]}
              onDayClick={handleDayClick}
              onEventClick={setSelectedEventId}
            />
          ) : (
            <WeekView
              currentWeek={currentDate}
              events={events as Parameters<typeof WeekView>[0]["events"]}
              onEventClick={setSelectedEventId}
            />
          )}
        </div>

        {/* Detail panel */}
        {selectedEventId && (
          <aside className="w-full md:w-80 border-t md:border-t-0 md:border-l shrink-0 overflow-hidden max-h-96 md:max-h-none">
            <EventDetailPanel
              eventId={selectedEventId}
              onClose={() => setSelectedEventId(null)}
              onEdit={handleEditEvent}
              onEnroll={() => { setEnrollEventId(selectedEventId); setSelectedEventId(null); }}
            />
          </aside>
        )}

        {/* Upcoming sidebar when nothing selected */}
        {!selectedEventId && (
          <aside className="w-72 border-l flex flex-col shrink-0 overflow-hidden">
            <div className="px-4 py-3 border-b">
              <h3 className="text-sm font-medium">Upcoming Events</h3>
            </div>
            <UpcomingList onSelect={setSelectedEventId} />
          </aside>
        )}
      </div>

      {/* Create / Edit dialog */}
      {createOpen && (
        <EventFormDialog
          open={createOpen}
          onClose={() => { setCreateOpen(false); setEditEvent(null); setCreateDate(undefined); }}
          initialDate={createDate}
          editEvent={editEvent}
        />
      )}

      {/* Design & print studio */}
      {studioOpen && (
        <PrintStudio open={studioOpen} onClose={() => setStudioOpen(false)} initialMonth={currentDate} />
      )}
      {/* Enrollment dialog */}
      {enrollEventId && (
        <EnrollmentWrapper eventId={enrollEventId} onClose={() => setEnrollEventId(null)} />
      )}
    </div>
  );
}

function UpcomingList({ onSelect }: { onSelect: (id: Id<"community_events">) => void }) {
  const upcoming = useQuery(api.communityEvents.listUpcoming, { limit: 20 });
  if (upcoming === undefined) {
    return <div className="p-3 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  }
  if (upcoming.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 p-6 text-center text-muted-foreground">
        <CalendarDays className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No upcoming events.</p>
        <p className="text-xs mt-1">Click "New Event" to add one.</p>
      </div>
    );
  }
  return (
    <div className="flex-1 overflow-auto p-3 space-y-2">
      {upcoming.map((e) => (
        <div
          key={e._id}
          onClick={() => onSelect(e._id)}
          className="rounded-lg border p-3 cursor-pointer hover:bg-muted/50 transition-colors"
        >
          <div className="flex items-start gap-2 justify-between">
            <span className="text-sm font-medium truncate flex-1">{e.title}</span>
            <Badge className={cn("text-[10px] shrink-0", TYPE_COLORS[e.eventType as EventType])}>
              {TYPE_LABELS[e.eventType as EventType]}
            </Badge>
          </div>
          <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {format(parseISO(e.startTime), "MMM d, h:mm a")}
          </div>
          {e.location && (
            <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
              <MapPin className="w-3 h-3" />{e.location}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// Handle enrollment dialog when event detail panel was closed
function EnrollmentWrapper({
  eventId,
  onClose,
}: {
  eventId: Id<"community_events">;
  onClose: () => void;
}) {
  const event = useQuery(api.communityEvents.get, { id: eventId });
  if (!event) return null;
  return (
    <EnrollmentDialog
      event={{ _id: eventId, title: event.title, maxCapacity: event.maxCapacity }}
      onClose={onClose}
    />
  );
}

export default function ActivitiesCalendarPage() {
  return (
    <Authenticated>
      <ActivitiesCalendarInner />
    </Authenticated>
  );
}
