import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import NameAvatar from "@/components/name-avatar.tsx";
import {
  Plus, CheckCircle2, XCircle, Clock, CalendarDays, User,
  Phone, ShieldCheck, Award, StickyNote, Pencil, Trash2,
  ChevronDown, ChevronRight, AlertCircle, Star, Target, TrendingUp,
  Briefcase, HeartHandshake, ClipboardList, UserCog, ClipboardCheck,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { format, parseISO, differenceInDays } from "date-fns";
import { motion } from "motion/react";
import { Authenticated } from "convex/react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { TYPE_LABELS } from "@/convex/timeOffRequests.ts";
import { CATEGORY_LABELS as PERF_CATEGORY_LABELS, CATEGORY_COLORS as PERF_CATEGORY_COLORS } from "@/convex/performanceNotes.ts";
import { StaffReviewsPanel, MyReviewsPanel, AdminReviewsOverviewPanel } from "./_components/performance-reviews.tsx";
import StationPinCard from "@/components/auto-lock/station-pin-card.tsx";

// ─── Helpers ─────────────────────────────────────────────────────────────────


function statusBadge(status: string) {
  if (status === "approved") return <Badge variant="outline" className="text-xs gap-0.5 bg-green-50 text-green-700 border-green-200"><CheckCircle2 className="w-3 h-3" />Approved</Badge>;
  if (status === "denied") return <Badge variant="outline" className="text-xs gap-0.5 bg-red-50 text-red-700 border-red-200"><XCircle className="w-3 h-3" />Denied</Badge>;
  return <Badge variant="outline" className="text-xs gap-0.5 bg-amber-50 text-amber-700 border-amber-200"><Clock className="w-3 h-3" />Pending</Badge>;
}

const PERF_ICONS: Record<string, React.ReactNode> = {
  commendation: <Star className="w-3.5 h-3.5" />,
  coaching: <TrendingUp className="w-3.5 h-3.5" />,
  warning: <AlertCircle className="w-3.5 h-3.5" />,
  review: <ClipboardList className="w-3.5 h-3.5" />,
  goal: <Target className="w-3.5 h-3.5" />,
  other: <StickyNote className="w-3.5 h-3.5" />,
};

// ─── Time-Off Request Form ────────────────────────────────────────────────────

function TimeOffForm({ onDone }: { onDone: () => void }) {
  const submit = useMutation(api.timeOffRequests.submit);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [type, setType] = useState<Doc<"time_off_requests">["type"]>("vacation");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const days = startDate && endDate ? differenceInDays(parseISO(endDate), parseISO(startDate)) + 1 : 0;

  const handleSubmit = async () => {
    if (!startDate || !endDate) { toast.error("Start and end dates are required"); return; }
    if (startDate > endDate) { toast.error("Start date must be before end date"); return; }
    setSaving(true);
    try {
      await submit({ startDate, endDate, type, reason: reason || undefined });
      toast.success("Time-off request submitted");
      onDone();
    } catch (e) {
      toast.error("Failed to submit request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Start Date *</Label>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">End Date *</Label>
          <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Type</Label>
          <Select value={type} onValueChange={(v) => setType(v as Doc<"time_off_requests">["type"])}>
            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(TYPE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end pb-0.5">
          {days > 0 && <p className="text-xs text-muted-foreground">{days} day{days !== 1 ? "s" : ""}</p>}
        </div>
        <div className="col-span-2">
          <Label className="text-xs">Reason (optional)</Label>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Brief description…" className="text-sm" />
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={handleSubmit} disabled={saving}>{saving ? "Submitting…" : "Submit Request"}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

// ─── My Time-Off Panel ────────────────────────────────────────────────────────

function MyTimeOffPanel() {
  const myRequests = useQuery(api.timeOffRequests.myRequests, {});
  const removeReq = useMutation(api.timeOffRequests.remove);
  const [showForm, setShowForm] = useState(false);

  const loading = myRequests === undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">My Time-Off Requests</h3>
        <Button size="sm" className="gap-1.5" onClick={() => setShowForm(true)}><Plus className="w-3.5 h-3.5" />New Request</Button>
      </div>

      {showForm && (
        <Card><CardContent className="pt-4"><TimeOffForm onDone={() => setShowForm(false)} /></CardContent></Card>
      )}

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : (myRequests ?? []).length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
            <EmptyTitle>No time-off requests</EmptyTitle>
            <EmptyDescription>Submit a request to get started.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button size="sm" onClick={() => setShowForm(true)}><Plus className="w-3.5 h-3.5 mr-1" />New Request</Button></EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-2">
          {(myRequests ?? []).map((r) => (
            <motion.div key={r._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center gap-3 rounded-xl border px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{TYPE_LABELS[r.type]}</span>
                    {statusBadge(r.status)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {format(parseISO(r.startDate), "MMM d")} – {format(parseISO(r.endDate), "MMM d, yyyy")}
                    {" · "}{differenceInDays(parseISO(r.endDate), parseISO(r.startDate)) + 1} day(s)
                  </p>
                  {r.reason && <p className="text-xs text-muted-foreground mt-0.5 italic">{r.reason}</p>}
                  {r.reviewNote && <p className="text-xs text-muted-foreground mt-0.5">Note: {r.reviewNote}</p>}
                </div>
                {r.status === "pending" && (
                  <Button
                    variant="ghost" size="icon" className="w-7 h-7 text-muted-foreground hover:text-destructive cursor-pointer"
                    onClick={() => removeReq({ id: r._id }).then(() => toast.success("Request cancelled"))}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Admin Time-Off Panel ─────────────────────────────────────────────────────

function AdminTimeOffPanel() {
  const allRequests = useQuery(api.timeOffRequests.listAll, {});
  const reviewReq = useMutation(api.timeOffRequests.review);
  const removeReq = useMutation(api.timeOffRequests.remove);
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "denied">("pending");

  const loading = allRequests === undefined;
  const filtered = (allRequests ?? []).filter((r) => statusFilter === "all" || r.status === statusFilter);

  const handleReview = async (id: Id<"time_off_requests">, status: "approved" | "denied") => {
    try {
      await reviewReq({ id, status, reviewNote: reviewNote[id] || undefined });
      toast.success(status === "approved" ? "Request approved" : "Request denied");
    } catch { toast.error("Failed to update"); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-semibold text-sm">Staff Time-Off Requests</h3>
        <div className="flex gap-1">
          {(["pending", "approved", "denied", "all"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors capitalize",
                statusFilter === f ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-accent border-border"
              )}
            >{f}</button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
            <EmptyTitle>No {statusFilter === "all" ? "" : statusFilter} requests</EmptyTitle>
            <EmptyDescription>No time-off requests match this filter.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => (
            <motion.div key={r._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              <div className="rounded-xl border px-4 py-3 space-y-2">
                <div className="flex items-start gap-3">
                  <NameAvatar name={r.staffName} className="size-8 text-xs" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{r.staffName}</span>
                      {r.staffRole && <Badge variant="secondary" className="text-xs">{r.staffRole}</Badge>}
                      {statusBadge(r.status)}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {TYPE_LABELS[r.type]} · {format(parseISO(r.startDate), "MMM d")} – {format(parseISO(r.endDate), "MMM d, yyyy")}
                      {" · "}{differenceInDays(parseISO(r.endDate), parseISO(r.startDate)) + 1} day(s)
                    </p>
                    {r.reason && <p className="text-xs text-muted-foreground italic">"{r.reason}"</p>}
                  </div>
                  <Button variant="ghost" size="icon" className="w-7 h-7 cursor-pointer" onClick={() => removeReq({ id: r._id })}>
                    <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                  </Button>
                </div>

                {r.status === "pending" && (
                  <div className="flex items-center gap-2 pt-1">
                    <Input
                      placeholder="Optional note…"
                      className="h-7 text-xs flex-1"
                      value={reviewNote[r._id] ?? ""}
                      onChange={(e) => setReviewNote((p) => ({ ...p, [r._id]: e.target.value }))}
                    />
                    <Button size="sm" className="h-7 text-xs gap-1 bg-green-600 hover:bg-green-700 cursor-pointer" onClick={() => handleReview(r._id, "approved")}>
                      <CheckCircle2 className="w-3 h-3" />Approve
                    </Button>
                    <Button size="sm" variant="destructive" className="h-7 text-xs gap-1 cursor-pointer" onClick={() => handleReview(r._id, "denied")}>
                      <XCircle className="w-3 h-3" />Deny
                    </Button>
                  </div>
                )}
                {r.reviewedAt && (
                  <p className="text-xs text-muted-foreground">
                    Reviewed {format(parseISO(r.reviewedAt), "MMM d, yyyy")}
                    {r.reviewNote && ` — "${r.reviewNote}"`}
                  </p>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Staff Profile Self-Edit ──────────────────────────────────────────────────

function SelfProfilePanel({ user }: { user: Doc<"users"> }) {
  const updateSelf = useMutation(api.users.updateSelfProfile);
  const [emergencyContactName, setEmergencyContactName] = useState(user.emergencyContactName ?? "");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(user.emergencyContactPhone ?? "");
  const [emergencyContactRelationship, setEmergencyContactRelationship] = useState(user.emergencyContactRelationship ?? "");
  const [certifications, setCertifications] = useState(user.certifications ?? "");
  const [bio, setBio] = useState(user.bio ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await updateSelf({
        emergencyContactName: emergencyContactName || undefined,
        emergencyContactPhone: emergencyContactPhone || undefined,
        emergencyContactRelationship: emergencyContactRelationship || undefined,
        certifications: certifications || undefined,
        bio: bio || undefined,
      });
      toast.success("Profile updated");
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      {/* Read-only info */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center gap-3 mb-4">
            <NameAvatar name={user.name} className="size-12" />
            <div>
              <p className="font-semibold">{user.name ?? "Unknown"}</p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
              {user.title && <p className="text-xs text-muted-foreground">{user.title}{user.department ? ` · ${user.department}` : ""}</p>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {user.phone && <div className="flex items-center gap-2 text-muted-foreground"><Phone className="w-3.5 h-3.5" />{user.phone}</div>}
            {user.hireDate && <div className="flex items-center gap-2 text-muted-foreground"><CalendarDays className="w-3.5 h-3.5" />Hired {format(parseISO(user.hireDate), "MMM d, yyyy")}</div>}
          </div>
        </CardContent>
      </Card>

      {/* Editable fields */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm flex items-center gap-2"><HeartHandshake className="w-4 h-4" />Emergency Contact</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Name</Label>
              <Input value={emergencyContactName} onChange={(e) => setEmergencyContactName(e.target.value)} placeholder="Jane Doe" className="h-8 text-sm" />
            </div>
            <div>
              <Label className="text-xs">Phone</Label>
              <Input value={emergencyContactPhone} onChange={(e) => setEmergencyContactPhone(e.target.value)} placeholder="(555) 555-5555" className="h-8 text-sm" />
            </div>
            <div>
              <Label className="text-xs">Relationship</Label>
              <Input value={emergencyContactRelationship} onChange={(e) => setEmergencyContactRelationship(e.target.value)} placeholder="Spouse, Parent…" className="h-8 text-sm" />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm flex items-center gap-2"><Award className="w-4 h-4" />Certifications & Bio</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label className="text-xs">Certifications (comma-separated)</Label>
            <Input value={certifications} onChange={(e) => setCertifications(e.target.value)} placeholder="CNA, CPR, First Aid…" className="h-8 text-sm" />
          </div>
          <div>
            <Label className="text-xs">Bio / About</Label>
            <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="A brief description of your experience…" className="text-sm" />
          </div>
        </CardContent>
      </Card>

      <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save Changes"}</Button>
    </div>
  );
}

// ─── Performance Notes Panel (admin view of a specific user) ─────────────────

function PerformanceNotesPanel({ subjectUserId, isAdmin }: { subjectUserId: Id<"users">; isAdmin: boolean }) {
  const notes = useQuery(api.performanceNotes.listForUser, { subjectUserId });
  const createNote = useMutation(api.performanceNotes.create);
  const removeNote = useMutation(api.performanceNotes.remove);
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState<Doc<"performance_notes">["category"]>("commendation");
  const [content, setContent] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleCreate = async () => {
    if (!content.trim()) { toast.error("Note content is required"); return; }
    setSaving(true);
    try {
      await createNote({ subjectUserId, category, content, isPrivate });
      toast.success("Note added");
      setContent(""); setShowForm(false);
    } catch { toast.error("Failed to add note"); }
    finally { setSaving(false); }
  };

  const loading = notes === undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">Performance Notes</h3>
        {isAdmin && <Button size="sm" className="gap-1.5" onClick={() => setShowForm(true)}><Plus className="w-3.5 h-3.5" />Add Note</Button>}
      </div>

      {showForm && isAdmin && (
        <Card><CardContent className="pt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Doc<"performance_notes">["category"])}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(PERF_CATEGORY_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} className="rounded" />
                Admin-only (private)
              </label>
            </div>
          </div>
          <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={3} placeholder="Note content…" className="text-sm" />
          <div className="flex gap-2">
            <Button size="sm" onClick={handleCreate} disabled={saving}>{saving ? "Saving…" : "Add Note"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
          </div>
        </CardContent></Card>
      )}

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : (notes ?? []).length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><StickyNote /></EmptyMedia>
            <EmptyTitle>No performance notes</EmptyTitle>
            <EmptyDescription>{isAdmin ? "Add a note to track commendations, coaching, or goals." : "No notes have been shared with you yet."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {(notes ?? []).map((n) => (
            <motion.div key={n._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              <div className="rounded-xl border px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={cn("text-xs gap-1", PERF_CATEGORY_COLORS[n.category])}>
                      {PERF_ICONS[n.category]}{PERF_CATEGORY_LABELS[n.category]}
                    </Badge>
                    {n.isPrivate && <Badge variant="secondary" className="text-xs">Private</Badge>}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-muted-foreground">{format(new Date(n._creationTime), "MMM d, yyyy")}</span>
                    {isAdmin && (
                      <Button variant="ghost" size="icon" className="w-6 h-6 cursor-pointer" onClick={() => removeNote({ id: n._id }).then(() => toast.success("Note removed"))}>
                        <Trash2 className="w-3 h-3 text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                </div>
                <p className="text-sm">{n.content}</p>
                <p className="text-xs text-muted-foreground">By {n.authorName}</p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Staff Detail Dialog ──────────────────────────────────────────────────────

function StaffDetailDialog({ userId, isAdmin, onClose }: { userId: Id<"users">; isAdmin: boolean; onClose: () => void }) {
  const users = useQuery(api.users.list);
  const user = users?.find((u) => u._id === userId);
  const timeOffRequests = useQuery(api.timeOffRequests.listForUser, { userId });
  const updateHR = useMutation(api.users.updateStaffHR);
  const [tab, setTab] = useState<"profile" | "timeoff" | "performance" | "reviews">("profile");
  const [editingHR, setEditingHR] = useState(false);
  const [hrForm, setHrForm] = useState({ emergencyContactName: "", emergencyContactPhone: "", emergencyContactRelationship: "", certifications: "", bio: "" });
  const [savingHR, setSavingHR] = useState(false);

  if (!user) return null;

  const openHREdit = () => {
    setHrForm({
      emergencyContactName: user.emergencyContactName ?? "",
      emergencyContactPhone: user.emergencyContactPhone ?? "",
      emergencyContactRelationship: user.emergencyContactRelationship ?? "",
      certifications: user.certifications ?? "",
      bio: user.bio ?? "",
    });
    setEditingHR(true);
  };

  const saveHR = async () => {
    setSavingHR(true);
    try {
      await updateHR({
        userId,
        emergencyContactName: hrForm.emergencyContactName || undefined,
        emergencyContactPhone: hrForm.emergencyContactPhone || undefined,
        emergencyContactRelationship: hrForm.emergencyContactRelationship || undefined,
        certifications: hrForm.certifications || undefined,
        bio: hrForm.bio || undefined,
      });
      toast.success("Updated");
      setEditingHR(false);
    } catch { toast.error("Failed"); }
    finally { setSavingHR(false); }
  };

  const certs = user.certifications?.split(",").map((c) => c.trim()).filter(Boolean) ?? [];

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <NameAvatar name={user.name} className="size-12" />
            <div>
              <DialogTitle className="text-base">{user.name ?? "Unknown"}</DialogTitle>
              <p className="text-xs text-muted-foreground">{user.title}{user.department ? ` · ${user.department}` : ""}</p>
            </div>
          </div>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "profile" | "timeoff" | "performance" | "reviews")}>
          <TabsList className="w-full">
            <TabsTrigger value="profile" className="flex-1">Profile</TabsTrigger>
            <TabsTrigger value="timeoff" className="flex-1">Time Off</TabsTrigger>
            {isAdmin && <TabsTrigger value="performance" className="flex-1">Notes</TabsTrigger>}
            {isAdmin && <TabsTrigger value="reviews" className="flex-1">Reviews</TabsTrigger>}
          </TabsList>

          <TabsContent value="profile" className="space-y-4 pt-3">
            {/* Contact */}
            <div className="space-y-1.5 text-sm">
              {user.email && <div className="flex items-center gap-2 text-muted-foreground"><span className="w-4">📧</span>{user.email}</div>}
              {user.phone && <div className="flex items-center gap-2 text-muted-foreground"><Phone className="w-4 h-4" />{user.phone}</div>}
              {user.hireDate && <div className="flex items-center gap-2 text-muted-foreground"><CalendarDays className="w-4 h-4" />Hired {format(parseISO(user.hireDate), "MMM d, yyyy")}</div>}
            </div>

            {/* Bio */}
            {user.bio && <div><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Bio</p><p className="text-sm">{user.bio}</p></div>}

            {/* Certifications */}
            {certs.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Certifications</p>
                <div className="flex flex-wrap gap-1.5">
                  {certs.map((c) => <Badge key={c} variant="secondary" className="text-xs gap-1"><Award className="w-3 h-3" />{c}</Badge>)}
                </div>
              </div>
            )}

            {/* Emergency contact */}
            {user.emergencyContactName && (
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Emergency Contact</p>
                <p className="text-sm">{user.emergencyContactName}{user.emergencyContactRelationship ? ` (${user.emergencyContactRelationship})` : ""}</p>
                {user.emergencyContactPhone && <p className="text-sm text-muted-foreground">{user.emergencyContactPhone}</p>}
              </div>
            )}

            {/* Admin: edit HR info */}
            {isAdmin && (
              editingHR ? (
                <div className="space-y-3 border rounded-xl p-3">
                  <p className="text-xs font-semibold">Edit HR Info</p>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: "Emergency Contact Name", key: "emergencyContactName", placeholder: "Jane Doe" },
                      { label: "Emergency Contact Phone", key: "emergencyContactPhone", placeholder: "(555) 555-5555" },
                      { label: "Relationship", key: "emergencyContactRelationship", placeholder: "Spouse" },
                      { label: "Certifications", key: "certifications", placeholder: "CNA, CPR" },
                    ].map(({ label, key, placeholder }) => (
                      <div key={key}>
                        <Label className="text-xs">{label}</Label>
                        <Input className="h-8 text-sm" placeholder={placeholder} value={hrForm[key as keyof typeof hrForm]} onChange={(e) => setHrForm((f) => ({ ...f, [key]: e.target.value }))} />
                      </div>
                    ))}
                    <div className="col-span-2">
                      <Label className="text-xs">Bio</Label>
                      <Textarea className="text-sm" rows={2} value={hrForm.bio} onChange={(e) => setHrForm((f) => ({ ...f, bio: e.target.value }))} />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={saveHR} disabled={savingHR}>{savingHR ? "Saving…" : "Save"}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingHR(false)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" variant="secondary" className="gap-1.5" onClick={openHREdit}><UserCog className="w-3.5 h-3.5" />Edit HR Info</Button>
              )
            )}
          </TabsContent>

          <TabsContent value="timeoff" className="pt-3">
            {timeOffRequests === undefined ? (
              <Skeleton className="h-32 w-full" />
            ) : timeOffRequests.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
                  <EmptyTitle>No requests</EmptyTitle>
                  <EmptyDescription>This staff member has no time-off requests.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="space-y-2">
                {timeOffRequests.map((r) => (
                  <div key={r._id} className="rounded-xl border px-4 py-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{TYPE_LABELS[r.type]}</span>
                      {statusBadge(r.status)}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {format(parseISO(r.startDate), "MMM d")} – {format(parseISO(r.endDate), "MMM d, yyyy")}
                    </p>
                    {r.reviewNote && <p className="text-xs text-muted-foreground">Note: {r.reviewNote}</p>}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {isAdmin && (
            <TabsContent value="performance" className="pt-3">
              <PerformanceNotesPanel subjectUserId={userId} isAdmin={isAdmin} />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="reviews" className="pt-3">
              <StaffReviewsPanel subjectUserId={userId} hireDate={user.hireDate} isAdmin={isAdmin} />
            </TabsContent>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function HRSelfServicePage() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const [viewUserId, setViewUserId] = useState<Id<"users"> | null>(null);
  const [tab, setTab] = useState<"my_profile" | "time_off" | "admin_timeoff" | "my_reviews" | "admin_reviews">("my_profile");

  const loading = currentUser === undefined;
  const isAdmin = currentUser?.role === "admin";

  if (loading) return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-32 w-full" />
    </div>
  );

  if (!currentUser) return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <p className="text-muted-foreground">Please sign in to view your HR profile.</p>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">HR & Staff Self-Service</h1>
        <p className="text-sm text-muted-foreground mt-1">Update your profile, request time off, and view your schedule.</p>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as "my_profile" | "time_off" | "admin_timeoff" | "my_reviews" | "admin_reviews")}>
        <TabsList>
          <TabsTrigger value="my_profile" className="gap-1.5"><User className="w-3.5 h-3.5" />My Profile</TabsTrigger>
          <TabsTrigger value="time_off" className="gap-1.5"><CalendarDays className="w-3.5 h-3.5" />My Time Off</TabsTrigger>
          <TabsTrigger value="my_reviews" className="gap-1.5"><ClipboardList className="w-3.5 h-3.5" />My Reviews</TabsTrigger>
          {isAdmin && <TabsTrigger value="admin_timeoff" className="gap-1.5"><ShieldCheck className="w-3.5 h-3.5" />Manage Requests</TabsTrigger>}
          {isAdmin && <TabsTrigger value="admin_reviews" className="gap-1.5"><ClipboardCheck className="w-3.5 h-3.5" />Reviews Overview</TabsTrigger>}
        </TabsList>

        <TabsContent value="my_profile" className="pt-4">
          <SelfProfilePanel user={currentUser} />
          <div className="mt-6">
            <StationPinCard />
          </div>
          {/* My performance notes (visible to self, non-private only) */}
          <div className="mt-6">
            <PerformanceNotesPanel subjectUserId={currentUser._id} isAdmin={isAdmin} />
          </div>
        </TabsContent>

        <TabsContent value="time_off" className="pt-4">
          <MyTimeOffPanel />
        </TabsContent>

        <TabsContent value="my_reviews" className="pt-4">
          <MyReviewsPanel />
        </TabsContent>

        {isAdmin && (
          <TabsContent value="admin_timeoff" className="pt-4">
            <AdminTimeOffPanel />
          </TabsContent>
        )}

        {isAdmin && (
          <TabsContent value="admin_reviews" className="pt-4">
            <AdminReviewsOverviewPanel />
          </TabsContent>
        )}
      </Tabs>

      {/* Staff detail dialog */}
      {viewUserId && (
        <StaffDetailDialog userId={viewUserId} isAdmin={isAdmin} onClose={() => setViewUserId(null)} />
      )}
    </div>
  );
}

// ─── Export StaffDetailDialog for use in staff directory ─────────────────────
export { StaffDetailDialog };
