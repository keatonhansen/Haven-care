import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { toast } from "sonner";
import NameAvatar from "@/components/name-avatar.tsx";
import {
  Search,
  Users,
  Phone,
  Mail,
  Pencil,
  UserX,
  UserCheck,
  Filter,
  Building2,
  CalendarDays,
  ShieldCheck,
  KeyRound,
} from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { format } from "date-fns";
import { useLinkedSearch } from "@/hooks/use-link-param.ts";
import { retentionUntil } from "@/convex/staffSeparationLogic.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import SeparationDialog from "./_components/separation-dialog.tsx";
import AccessDialog from "./_components/access-dialog.tsx";
import { readStaffSession } from "@/lib/staff-session.ts";

type User = Doc<"users">;
type Role = NonNullable<User["role"]>;

const ROLE_OPTIONS: { value: Role; label: string; color: string }[] = [
  { value: "corporate", label: "Corporate", color: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200" },
  { value: "admin", label: "Admin", color: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" },
  { value: "sales", label: "Sales", color: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300" },
  { value: "nursing", label: "Nursing", color: "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300" },
  { value: "billing", label: "Billing", color: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" },
  { value: "maintenance", label: "Maintenance", color: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300" },
  { value: "front_desk", label: "Front Desk", color: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300" },
  { value: "cna", label: "CNA", color: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300" },
  { value: "med_tech", label: "Med Tech", color: "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300" },
  { value: "dining", label: "Dining", color: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300" },
  { value: "housekeeper", label: "Housekeeper", color: "bg-lime-100 text-lime-700 dark:bg-lime-950 dark:text-lime-300" },
  { value: "driver", label: "Driver", color: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  { value: "activities", label: "Activities", color: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950 dark:text-fuchsia-300" },
  { value: "clinical", label: "Clinical", color: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" },
  { value: "marketing", label: "Marketing", color: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" },
  { value: "scheduling", label: "Scheduling", color: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300" },
];

function getRoleInfo(role?: Role) {
  return ROLE_OPTIONS.find((r) => r.value === role);
}


// ─── Edit Staff Dialog ─────────────────────────────────────────────────────────

type EditForm = {
  role: Role;
  title: string;
  department: string;
  phone: string;
  hireDate: string;
  notes: string;
  locationId: string;
};

function EditStaffDialog({
  user,
  currentUser,
  onClose,
}: {
  user: User;
  currentUser: User;
  onClose: () => void;
}) {
  const updateRole = useMutation(api.users.updateRole);
  const updateProfile = useMutation(api.users.updateStaffProfile);
  const assignLocation = useMutation(api.locations.assignUserLocation);
  const resetMfa = useMutation(api.mfa.resetForUser);
  const locations = useQuery(api.locations.list);
  const [form, setForm] = useState<EditForm>({
    role: user.role ?? "sales",
    title: user.title ?? "",
    department: user.department ?? "",
    phone: user.phone ?? "",
    hireDate: user.hireDate ?? "",
    notes: user.notes ?? "",
    locationId: user.locationId ?? "",
  });
  const [saving, setSaving] = useState(false);
  const isAdmin = currentUser.role === "admin" || currentUser.role === "corporate";

  const sf = (key: keyof EditForm, val: string) => setForm((f) => ({ ...f, [key]: val }));

  // Lost phone: clears this person's authenticator and signs them out everywhere.
  // They set up a new one at their next sign-in. Nobody can reset their own.
  const handleResetMfa = async () => {
    if (!window.confirm(`Reset ${user.name ?? "this person"}'s authenticator? They will be signed out and must set it up again.`)) return;
    try {
      const sessionId = readStaffSession();
      await resetMfa({ targetUserId: user._id, ...(sessionId ? { sessionId } : {}) });
      toast.success("Authenticator reset. They will set up a new one at next sign-in.");
    } catch (e) {
      toast.error(errorText(e, "Could not reset the authenticator"));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const ops: Promise<unknown>[] = [
        updateProfile({
          userId: user._id,
          phone: form.phone || undefined,
          title: form.title || undefined,
          department: form.department || undefined,
          hireDate: form.hireDate || undefined,
          notes: form.notes || undefined,
        }),
      ];
      if (form.role !== user.role) {
        ops.push(updateRole({ userId: user._id, role: form.role }));
      }
      if (form.role !== "corporate" && form.locationId && form.locationId !== user.locationId) {
        ops.push(assignLocation({ userId: user._id, locationId: form.locationId as Id<"locations"> }));
      }
      await Promise.all(ops);
      toast.success("Staff profile updated");
      onClose();
    } catch {
      toast.error("Failed to update. Only admins can edit staff profiles.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Staff Profile</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {/* Avatar + name */}
          <div className="flex items-center gap-3">
            <NameAvatar name={user.name} className="size-12" />
            <div>
              <p className="font-semibold">{user.name ?? "Unknown"}</p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Role</Label>
              <Select value={form.role} onValueChange={(v) => sf("role", v)} disabled={!isAdmin}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Job Title</Label>
              <Input value={form.title} onChange={(e) => sf("title", e.target.value)} placeholder="Director of Nursing" disabled={!isAdmin} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Department</Label>
              <Input value={form.department} onChange={(e) => sf("department", e.target.value)} placeholder="Nursing" disabled={!isAdmin} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Phone</Label>
              <Input value={form.phone} onChange={(e) => sf("phone", e.target.value)} placeholder="(555) 555-5555" disabled={!isAdmin} />
            </div>
            {form.role !== "corporate" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Location</Label>
                <Select value={form.locationId} onValueChange={(v) => sf("locationId", v)} disabled={!isAdmin}>
                  <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                  <SelectContent>
                    {locations?.map((loc) => (
                      <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="col-span-2 space-y-1.5">
              <Label className="text-xs">Hire Date</Label>
              <Input type="date" value={form.hireDate} onChange={(e) => sf("hireDate", e.target.value)} disabled={!isAdmin} />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label className="text-xs">Admin Notes (private)</Label>
              <Textarea value={form.notes} onChange={(e) => sf("notes", e.target.value)} rows={2} placeholder="Internal notes visible to admins only..." disabled={!isAdmin} />
            </div>
          </div>

          {!isAdmin && (
            <p className="text-xs text-muted-foreground text-center">Only admins can edit staff profiles.</p>
          )}
        </div>
        <DialogFooter>
          {isAdmin && user._id !== currentUser._id && (
            <Button variant="outline" className="mr-auto" onClick={handleResetMfa}>Reset authenticator</Button>
          )}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {isAdmin && (
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save Changes"}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Staff Card ────────────────────────────────────────────────────────────────

function StaffCard({
  user,
  currentUser,
  onEdit,
  onAccess,
  accessChanges,
  locationName,
}: {
  user: User;
  currentUser: User;
  onEdit: (u: User) => void;
  onAccess: (u: User) => void;
  accessChanges: number;
  locationName?: string;
}) {
  const reinstate = useMutation(api.staffSeparation.reinstate);
  const [separating, setSeparating] = useState(false);
  const isAdmin = currentUser.role === "admin" || currentUser.role === "corporate";
  const isActive = user.isActive !== false; // default to active
  const roleInfo = getRoleInfo(user.role);

  const handleToggleActive = async () => {
    if (isActive) return setSeparating(true);
    try {
      await reinstate({ userId: user._id });
      toast.success("Staff member reactivated");
    } catch (e) {
      toast.error(errorText(e, "Only admins can change staff status"));
    }
  };

  return (
    <Card className={!isActive ? "opacity-60" : ""}>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-start gap-3">
          {/* Avatar */}
          <NameAvatar name={user.name} className="size-11" />

          {/* Info */}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-sm">{user.name ?? "Unknown"}</span>
              {!isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
              {user._id === currentUser._id && (
                <Badge variant="secondary" className="text-xs gap-1 bg-primary/10 text-primary">
                  <ShieldCheck className="w-3 h-3" /> You
                </Badge>
              )}
            </div>
            {user.title && <p className="text-xs text-muted-foreground">{user.title}{user.department ? ` · ${user.department}` : ""}</p>}
            {roleInfo && (
              <span className={`inline-block text-xs px-2 py-0.5 rounded-full font-medium ${roleInfo.color}`}>
                {roleInfo.label}
              </span>
            )}
            {locationName && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium bg-muted text-muted-foreground ml-1.5">
                <Building2 className="w-3 h-3" />{locationName}
              </span>
            )}
            {accessChanges > 0 && (
              <button
                type="button"
                onClick={() => onAccess(user)}
                className="cursor-pointer inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-800 ml-1.5"
              >
                <KeyRound className="w-3 h-3" />{accessChanges} personal access change{accessChanges === 1 ? "" : "s"}
              </button>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-1">
              {user.email && (
                <a href={`mailto:${user.email}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
                  <Mail className="w-3 h-3" />{user.email}
                </a>
              )}
              {user.phone && (
                <a href={`tel:${user.phone}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
                  <Phone className="w-3 h-3" />{user.phone}
                </a>
              )}
              {user.hireDate && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarDays className="w-3 h-3" />Hired {format(new Date(user.hireDate), "MMM d, yyyy")}
                </span>
              )}
            </div>
            {user.terminationDate && (
              <p className="text-xs text-muted-foreground pt-1">
                Left {dateLabel(user.terminationDate)}{user.terminationReason ? ` · ${user.terminationReason}` : ""} · keep file until {dateLabel(retentionUntil(user.terminationDate))}
              </p>
            )}
          </div>

          {/* Actions */}
          {isAdmin && user._id !== currentUser._id && (
            <div className="flex items-center gap-1 shrink-0">
              <Button variant="ghost" size="sm" onClick={() => onEdit(user)} title="Edit profile">
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              {user.role !== "corporate" && (
                <Button variant="ghost" size="sm" className="cursor-pointer" onClick={() => onAccess(user)} title="Access and permissions">
                  <KeyRound className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={handleToggleActive}
                title={isActive ? "End employment" : "Reactivate"}
              >
                {isActive ? (
                  <UserX className="w-3.5 h-3.5 text-destructive" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5 text-green-700" />
                )}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
      {separating && <SeparationDialog user={user} onClose={() => setSeparating(false)} />}
    </Card>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function StaffDirectoryPage() {
  const users = useQuery(api.users.list);
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const [search, setSearch] = useLinkedSearch();
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [locationFilter, setLocationFilter] = useState<string>("all");
  const [showInactive, setShowInactive] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [accessUser, setAccessUser] = useState<User | null>(null);
  const canManageAccess = currentUser?.role === "admin" || currentUser?.role === "corporate";
  const accessCounts = useQuery(api.staffPermissions.counts, canManageAccess ? {} : "skip");

  if (!users || !currentUser) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      </div>
    );
  }

  const locationNameById = new Map((locations ?? []).map((l) => [l._id, l.name]));
  const isCorporate = currentUser.role === "corporate";
  const card = (u: User) => (
    <StaffCard
      key={u._id}
      user={u}
      currentUser={currentUser}
      onEdit={setEditUser}
      onAccess={setAccessUser}
      accessChanges={accessCounts?.[u._id] ?? 0}
      locationName={u.locationId ? locationNameById.get(u.locationId) : undefined}
    />
  );

  // Filter
  const filtered = users.filter((u) => {
    const active = u.isActive !== false;
    if (!showInactive && !active) return false;
    if (roleFilter !== "all" && u.role !== roleFilter) return false;
    if (isCorporate && locationFilter !== "all" && u.locationId !== locationFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.title?.toLowerCase().includes(q) ||
        u.department?.toLowerCase().includes(q) ||
        u.role?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Group by role
  const grouped: Record<string, User[]> = {};
  filtered.forEach((u) => {
    const key = u.role ?? "unknown";
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(u);
  });

  const activeCount = users.filter((u) => u.isActive !== false).length;
  const inactiveCount = users.filter((u) => u.isActive === false).length;

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">Staff Directory</h1>
            <p className="text-muted-foreground text-sm mt-1">
              {activeCount} active staff member{activeCount !== 1 ? "s" : ""}
              {inactiveCount > 0 && ` · ${inactiveCount} inactive`}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-48 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search staff..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground shrink-0" />
            <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v as Role | "all")}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="All roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All roles</SelectItem>
                {ROLE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isCorporate && locations && locations.length > 0 && (
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
              <Select value={locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger className="w-40">
                  <SelectValue placeholder="All locations" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All locations</SelectItem>
                  {locations.map((loc) => (
                    <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {inactiveCount > 0 && (
            <Button
              variant={showInactive ? "default" : "ghost"}
              size="sm"
              onClick={() => setShowInactive((v) => !v)}
            >
              {showInactive ? "Hide" : "Show"} Inactive
            </Button>
          )}
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total Staff", value: activeCount, icon: Users },
            { label: "Roles", value: new Set(users.filter(u => u.isActive !== false).map(u => u.role)).size, icon: Building2 },
            { label: "Admin", value: users.filter(u => u.role === "admin" && u.isActive !== false).length, icon: ShieldCheck },
            { label: "Clinical", value: users.filter(u => (u.role === "nursing" || u.role === "cna" || u.role === "clinical" || u.role === "med_tech") && u.isActive !== false).length, icon: UserCheck },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="bg-muted/50 rounded-xl p-4 flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-background flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4 text-muted-foreground" />
              </div>
              <div>
                <p className="text-xl font-bold leading-none">{value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Staff list */}
        {filtered.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Users /></EmptyMedia>
              <EmptyTitle>No staff found</EmptyTitle>
              <EmptyDescription>Try adjusting your search or filter</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : roleFilter !== "all" ? (
          // Flat list when filtering by role
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map(card)}
          </div>
        ) : (
          // Grouped by role
          <div className="space-y-6">
            {ROLE_OPTIONS.filter((r) => grouped[r.value]?.length).map((roleOpt) => (
              <div key={roleOpt.value}>
                <div className="flex items-center gap-2 mb-3">
                  <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${roleOpt.color}`}>
                    {roleOpt.label}
                  </span>
                  <span className="text-xs text-muted-foreground">{grouped[roleOpt.value].length} member{grouped[roleOpt.value].length !== 1 ? "s" : ""}</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {grouped[roleOpt.value].map(card)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {accessUser && <AccessDialog user={accessUser} onClose={() => setAccessUser(null)} />}

      {/* Edit dialog */}
      {editUser && (
        <EditStaffDialog
          user={editUser}
          currentUser={currentUser}
          onClose={() => setEditUser(null)}
        />
      )}
    </div>
  );
}
