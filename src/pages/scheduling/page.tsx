import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
  CalendarDays,
  Clock,
  User,
  HandHelping,
} from "lucide-react";
import { Authenticated, Unauthenticated } from "convex/react";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { CoverageBoard, RequestCoverageDialog } from "./_components/coverage-board.tsx";
import CoverageGaps from "./_components/coverage-gaps.tsx";
import { formatTime } from "./_lib/format.ts";
import { Switch } from "@/components/ui/switch.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { StatusBadge, StatusBanner } from "@/components/status-badge.tsx";
import DacsOverrideField from "@/components/staff-readiness/dacs-override-field.tsx";
import CprCoverageAlert from "@/components/staff-readiness/cpr-coverage-alert.tsx";
import { DACS_LABELS, overrideProblem } from "@/convex/staffReadinessLogic.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Shift = Doc<"staff_shifts">;
type StaffUser = Doc<"users">;

// --- Helpers ---

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatWeekLabel(weekStart: string): string {
  const start = new Date(weekStart + "T00:00:00Z");
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return `${start.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} – ${end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
}

const ROLE_COLORS: Record<string, string> = {
  admin: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300",
  nursing: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
  cna: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-300",
  med_tech: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300",
  front_desk: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300",
  dining: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  maintenance: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300",
  housekeeper: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300",
  activities: "bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-300",
  clinical: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  sales: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  marketing: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  driver: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  billing: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300",
  scheduling: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// --- Shift Form Dialog ---

type ShiftFormProps = {
  open: boolean;
  onClose: () => void;
  staff: StaffUser[];
  weekDates: string[];
  editShift?: Shift | null;
  prefillDate?: string;
};

function ShiftFormDialog({ open, onClose, staff, weekDates, editShift, prefillDate }: ShiftFormProps) {
  const createShift = useMutation(api.staffShifts.create);
  const updateShift = useMutation(api.staffShifts.update);

  const [userId, setUserId] = useState<string>(editShift?.userId ?? "");
  const [date, setDate] = useState(editShift?.date ?? prefillDate ?? weekDates[0] ?? "");
  const [startTime, setStartTime] = useState(editShift?.startTime ?? "07:00");
  const [endTime, setEndTime] = useState(editShift?.endTime ?? "15:00");
  const [role, setRole] = useState(editShift?.role ?? "");
  const [notes, setNotes] = useState(editShift?.notes ?? "");
  const [secureUnit, setSecureUnit] = useState(editShift?.secureUnit ?? false);
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);

  const activeStaff = staff.filter((s) => s.isActive !== false);
  const dacs = useQuery(api.staffReadiness.dacsCheck, userId && date ? { userId: userId as Id<"users">, date } : "skip");
  // An existing override stays valid while the person and day don't change
  const keepsOverride = !!editShift?.supervisedOverride && editShift.userId === userId && editShift.date === date;
  const needsOverride = !!dacs && !dacs.canWorkSolo && !keepsOverride;

  const handleSave = async () => {
    if (!userId || !date || !startTime || !endTime) {
      toast.error("Please fill in all required fields.");
      return;
    }
    if (needsOverride) {
      const problem = overrideProblem(overrideReason);
      if (problem) return void toast.error(problem);
    }
    const override = needsOverride ? { overrideReason: overrideReason.trim() } : {};
    setSaving(true);
    try {
      if (editShift) {
        await updateShift({
          shiftId: editShift._id,
          userId: userId as Id<"users">,
          date,
          startTime,
          endTime,
          role: role || undefined,
          notes: notes || undefined,
          secureUnit,
          ...override,
        });
        toast.success("Shift updated.");
      } else {
        await createShift({
          userId: userId as Id<"users">,
          date,
          startTime,
          endTime,
          role: role || undefined,
          notes: notes || undefined,
          secureUnit,
          ...override,
        });
        toast.success(needsOverride ? "Shift added with a supervised onboarding override." : "Shift added.");
      }
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Failed to save shift. Admin access required."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editShift ? "Edit Shift" : "Add Shift"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label>Staff Member *</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger>
                <SelectValue placeholder="Select staff member..." />
              </SelectTrigger>
              <SelectContent>
                {activeStaff.map((s) => (
                  <SelectItem key={s._id} value={s._id}>
                    {s.name ?? s.email ?? "Unknown"} {s.role ? `— ${s.role}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {needsOverride && dacs && (
            <DacsOverrideField id="shift-override" name={dacs.name} statusLabel={DACS_LABELS[dacs.status]}
              canOverride value={overrideReason} onChange={setOverrideReason} />
          )}
          {keepsOverride && editShift?.supervisedOverride && (
            <StatusBanner tone="warning">
              Supervised onboarding override by {editShift.supervisedOverride.byName}: {editShift.supervisedOverride.reason}
            </StatusBanner>
          )}

          <div className="space-y-1.5">
            <Label>Date *</Label>
            <Select value={date} onValueChange={setDate}>
              <SelectTrigger>
                <SelectValue placeholder="Select date..." />
              </SelectTrigger>
              <SelectContent>
                {weekDates.map((d, i) => (
                  <SelectItem key={d} value={d}>
                    {DAYS[i]} — {new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Start Time *</Label>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>End Time *</Label>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Role / Position Override</Label>
            <Input
              placeholder="e.g. CNA, Charge Nurse..."
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Leave blank to use the staff member's default role.</p>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-sm cursor-pointer">
            <span>Works in memory care unit</span>
            <Switch checked={secureUnit} onCheckedChange={setSecureUnit} />
          </label>

          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea
              placeholder="Special instructions, coverage notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : editShift ? "Save Changes" : "Add Shift"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Main Page ---

function SchedulingInner() {
  const today = new Date();
  const [weekStart, setWeekStart] = useState(() => isoDate(getMondayOfWeek(today)));
  const [showForm, setShowForm] = useState(false);
  const [editShift, setEditShift] = useState<Shift | null>(null);
  const [prefillDate, setPrefillDate] = useState<string | undefined>(undefined);
  const [filterRole, setFilterRole] = useState("all");
  const { filterValue: locationFilter, setFilter: setLocationFilter } = useHomeCommunity();
  const [coverageShift, setCoverageShift] = useState<Shift | null>(null);

  const currentUser = useQuery(api.users.getCurrentUser);
  const locationsList = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";

  const allStaff = useQuery(api.users.list);
  const shifts = useQuery(api.staffShifts.listByWeek, {
    weekStart,
    locationId: isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined,
  });
  const removeShift = useMutation(api.staffShifts.remove);
  const { confirm, ConfirmDialog } = useConfirm();

  const isAdmin = currentUser?.role === "admin" || currentUser?.role === "corporate";
  // Corporate viewing all locations: check the first community until one is picked
  const coverageLocation = isCorporate
    ? (locationFilter !== "all" ? (locationFilter as Id<"locations">) : locationsList[0]?._id)
    : undefined;

  const weekDates = useMemo(() => {
    const start = new Date(weekStart + "T00:00:00Z");
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setUTCDate(start.getUTCDate() + i);
      return isoDate(d);
    });
  }, [weekStart]);

  const goWeek = (delta: number) => {
    const d = new Date(weekStart + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + delta * 7);
    setWeekStart(isoDate(d));
  };

  const staffMap = useMemo(() => {
    const m = new Map<string, StaffUser>();
    allStaff?.forEach((s) => m.set(s._id, s));
    return m;
  }, [allStaff]);

  // Group shifts by date
  const shiftsByDate = useMemo(() => {
    const m = new Map<string, Shift[]>();
    weekDates.forEach((d) => m.set(d, []));
    shifts?.forEach((s) => {
      const arr = m.get(s.date);
      if (arr) arr.push(s);
    });
    return m;
  }, [shifts, weekDates]);

  // Unique roles in shifts for filter
  const rolesInShifts = useMemo(() => {
    const roles = new Set<string>();
    allStaff?.forEach((s) => { if (s.role) roles.add(s.role); });
    return Array.from(roles).sort();
  }, [allStaff]);

  const handleDelete = async (shiftId: Id<"staff_shifts">) => {
    const ok = await confirm({ title: "Delete this shift?", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await removeShift({ shiftId });
      toast.success("Shift removed.");
    } catch {
      toast.error("Failed to delete shift.");
    }
  };

  const openAdd = (date?: string) => {
    setEditShift(null);
    setPrefillDate(date);
    setShowForm(true);
  };

  const openEdit = (shift: Shift) => {
    setEditShift(shift);
    setPrefillDate(undefined);
    setShowForm(true);
  };

  const todayStr = isoDate(today);

  if (!allStaff || !shifts) {
    return (
      <div className="p-6 space-y-4 max-w-7xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-64" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-primary" /> Staff Scheduling
          </h1>
          <p className="text-sm text-muted-foreground">Weekly shift schedule</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {/* Location filter (corporate only) */}
          {isCorporate && (
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="All Locations" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations</SelectItem>
                {locationsList.map((l) => (
                  <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {/* Role filter */}
          <Select value={filterRole} onValueChange={setFilterRole}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="All Roles" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Roles</SelectItem>
              {rolesInShifts.map((r) => (
                <SelectItem key={r} value={r}>{r.replace(/_/g, " ")}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isAdmin && (
            <Button onClick={() => openAdd()} size="sm">
              <Plus className="w-4 h-4 mr-1" /> Add Shift
            </Button>
          )}
        </div>
      </div>

      {/* 24/7 CPR coverage: red alert for any upcoming shift with nobody CPR-certified on duty */}
      {(!isCorporate || coverageLocation) && <CprCoverageAlert locationId={coverageLocation} />}

      {/* Coverage board */}
      {currentUser && <CoverageBoard currentUserId={currentUser._id} isAdmin={isAdmin} />}

      {/* Safety coverage: one community at a time */}
      {(!isCorporate || coverageLocation) && <CoverageGaps weekStart={weekStart} locationId={coverageLocation} />}

      {/* Week navigation */}
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" onClick={() => goWeek(-1)}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <div className="text-center">
          <p className="font-semibold text-sm">{formatWeekLabel(weekStart)}</p>
          <button
            onClick={() => setWeekStart(isoDate(getMondayOfWeek(today)))}
            className="text-xs text-primary hover:underline"
          >
            Jump to this week
          </button>
        </div>
        <Button variant="ghost" size="icon" onClick={() => goWeek(1)}>
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {/* Weekly grid */}
      <div className="grid grid-cols-1 sm:grid-cols-7 gap-3">
        {weekDates.map((date, i) => {
          const dayShifts = (shiftsByDate.get(date) ?? []).filter((s) => {
            if (filterRole === "all") return true;
            const staffMember = staffMap.get(s.userId);
            const shiftRole = s.role ?? staffMember?.role ?? "";
            return shiftRole === filterRole;
          });

          const isToday = date === todayStr;

          return (
            <div
              key={date}
              className={cn(
                "rounded-xl border p-3 min-h-[160px] flex flex-col gap-2",
                isToday ? "border-primary/50 bg-primary/5 dark:bg-primary/10" : "bg-card"
              )}
            >
              {/* Day header */}
              <div className="flex items-center justify-between">
                <div>
                  <p className={cn("text-sm font-semibold", isToday && "text-primary")}>{DAYS[i]}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
                  </p>
                </div>
                {isAdmin && (
                  <button
                    onClick={() => openAdd(date)}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Shift cards */}
              <div className="flex flex-col gap-1.5 flex-1">
                {dayShifts.length === 0 && (
                  <p className="text-xs text-muted-foreground italic text-center mt-4">No shifts</p>
                )}
                {dayShifts
                  .sort((a, b) => a.startTime.localeCompare(b.startTime))
                  .map((shift) => {
                    const staffMember = staffMap.get(shift.userId);
                    const displayRole = shift.role ?? staffMember?.role ?? "";
                    const colorClass = ROLE_COLORS[displayRole] ?? "bg-muted text-muted-foreground";

                    return (
                      <div
                        key={shift._id}
                        className="rounded-lg border p-2 bg-background group relative"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <User className="w-3 h-3 text-muted-foreground shrink-0" />
                              <span className="text-xs font-medium truncate">
                                {staffMember?.name ?? staffMember?.email ?? "Unknown"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 text-muted-foreground shrink-0" />
                              <span className="text-[11px] text-muted-foreground">
                                {formatTime(shift.startTime)} – {formatTime(shift.endTime)}
                              </span>
                            </div>
                            {displayRole && (
                              <Badge className={cn("text-[10px] px-1.5 py-0 mt-1 h-4", colorClass)}>
                                {displayRole.replace(/_/g, " ")}
                              </Badge>
                            )}
                            {shift.secureUnit && (
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 mt-1 ml-1 h-4">memory care</Badge>
                            )}
                            {shift.supervisedOverride && (
                              <StatusBadge tone="warning" className="mt-1" title={`Supervised onboarding: ${shift.supervisedOverride.reason}`}>Supervised</StatusBadge>
                            )}
                            {shift.notes && (
                              <p className="text-[10px] text-muted-foreground mt-1 italic">{shift.notes}</p>
                            )}
                          </div>
                          {isAdmin && (
                            <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                              <button
                                onClick={() => openEdit(shift)}
                                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => handleDelete(shift._id)}
                                className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                        {(shift.userId === currentUser?._id || isAdmin) && (
                          <button
                            onClick={() => setCoverageShift(shift)}
                            className="mt-1.5 flex items-center gap-1 text-[10px] text-primary hover:underline"
                          >
                            <HandHelping className="w-3 h-3" /> Request coverage
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary bar */}
      {shifts.length > 0 && (
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground border-t pt-3">
          <span>{shifts.length} shift{shifts.length !== 1 ? "s" : ""} this week</span>
          <span>{new Set(shifts.map((s) => s.userId)).size} staff scheduled</span>
          {!isAdmin && (
            <span className="text-amber-700 dark:text-amber-400">
              Contact an admin to add or change shifts.
            </span>
          )}
        </div>
      )}

      {/* Form dialog */}
      {showForm && (
        <ShiftFormDialog
          open={showForm}
          onClose={() => { setShowForm(false); setEditShift(null); }}
          staff={isCorporate ? allStaff : allStaff.filter((s) => s.locationId === currentUser?.locationId)}
          weekDates={weekDates}
          editShift={editShift}
          prefillDate={prefillDate}
        />
      )}
      {coverageShift && (
        <RequestCoverageDialog shift={coverageShift} onClose={() => setCoverageShift(null)} />
      )}
      {ConfirmDialog}
    </div>
  );
}

export default function SchedulingPage() {
  return (
    <>
      <Unauthenticated>
        <div className="p-6 text-center text-muted-foreground">Please sign in to view the schedule.</div>
      </Unauthenticated>
      <Authenticated>
        <SchedulingInner />
      </Authenticated>
    </>
  );
}
