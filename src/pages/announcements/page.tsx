import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty";
import { Megaphone, PlusCircle, Pin, Pencil, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { motion, AnimatePresence } from "motion/react";
import { useLinkParam } from "@/hooks/use-link-param.ts";

const AUDIENCE_OPTIONS = [
  { value: "all", label: "All Staff" },
  { value: "admin", label: "Admin" },
  { value: "nursing", label: "Nursing" },
  { value: "clinical", label: "Clinical" },
  { value: "cna", label: "CNA" },
  { value: "front_desk", label: "Front Desk" },
  { value: "dining", label: "Dining" },
  { value: "maintenance", label: "Maintenance" },
  { value: "activities", label: "Activities" },
];

type Announcement = {
  _id: Id<"announcements">;
  _creationTime: number;
  title: string;
  body: string;
  pinned?: boolean;
  expiresAt?: string;
  audience?: string;
  locationId?: Id<"locations">;
  creatorName: string;
  isRead: boolean;
  createdBy: Id<"users">;
};

type FormState = {
  title: string;
  body: string;
  pinned: boolean;
  expiresAt: string;
  audience: string;
  locationId: string;
};

const DEFAULT_FORM: FormState = { title: "", body: "", pinned: false, expiresAt: "", audience: "all", locationId: "" };

function AnnouncementDialog({
  open,
  onClose,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Announcement | null;
}) {
  const create = useMutation(api.announcements.create);
  const update = useMutation(api.announcements.update);
  const remove = useMutation(api.announcements.remove);
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";

  const [form, setForm] = useState<FormState>(
    initial
      ? { title: initial.title, body: initial.body, pinned: initial.pinned ?? false, expiresAt: initial.expiresAt ?? "", audience: initial.audience ?? "all", locationId: initial.locationId ?? "" }
      : DEFAULT_FORM,
  );
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function handleSave() {
    if (!form.title.trim() || !form.body.trim()) return toast.error("Title and body are required");
    setSaving(true);
    try {
      const args = {
        title: form.title.trim(),
        body: form.body.trim(),
        pinned: form.pinned || undefined,
        expiresAt: form.expiresAt || undefined,
        audience: form.audience || undefined,
        locationId: (isCorporate && form.locationId ? form.locationId : undefined) as Id<"locations"> | undefined,
      };
      if (initial) {
        await update({ id: initial._id, ...args });
      } else {
        await create(args);
      }
      toast.success(initial ? "Announcement updated" : "Announcement posted");
      onClose();
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!initial) return;
    setSaving(true);
    try {
      await remove({ id: initial._id });
      toast.success("Announcement deleted");
      onClose();
    } catch {
      toast.error("Failed to delete");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Announcement" : "New Announcement"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label>Title *</Label>
            <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Announcement title" />
          </div>
          <div className="space-y-1">
            <Label>Message *</Label>
            <Textarea rows={5} value={form.body} onChange={(e) => set("body", e.target.value)} placeholder="Announcement body..." />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Audience</Label>
              <Select value={form.audience} onValueChange={(v) => set("audience", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {AUDIENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Expires (optional)</Label>
              <Input type="date" value={form.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} />
            </div>
          </div>
          {isCorporate && (
            <div className="space-y-1">
              <Label>Location</Label>
              <Select value={form.locationId || "all"} onValueChange={(v) => set("locationId", v === "all" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="All Locations" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Locations (company-wide)</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={form.pinned} onChange={(e) => set("pinned", e.target.checked)} className="rounded" />
            Pin to top
          </label>
        </div>
        <DialogFooter className="flex gap-2 justify-between">
          {initial && (
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={saving}>Delete</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Post"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AnnouncementCard({
  announcement,
  canEdit,
  onEdit,
  locationName,
}: {
  announcement: Announcement;
  canEdit: boolean;
  onEdit: () => void;
  locationName?: string;
}) {
  const markRead = useMutation(api.announcements.markRead);
  const [expanded, setExpanded] = useState(!announcement.isRead);

  async function handleMarkRead() {
    try {
      await markRead({ announcementId: announcement._id });
    } catch {
      // silent
    }
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      <Card
        className={cn(
          "transition-all",
          announcement.pinned && "border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/10",
          !announcement.isRead && "ring-2 ring-primary/20",
        )}
      >
        <CardContent className="p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {announcement.pinned && (
                <Pin className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              )}
              <span
                className="font-semibold cursor-pointer hover:text-primary transition-colors"
                onClick={() => setExpanded((e) => !e)}
              >
                {announcement.title}
              </span>
              {!announcement.isRead && (
                <Badge className="text-xs bg-primary/10 text-primary border-primary/20">New</Badge>
              )}
              {announcement.audience && announcement.audience !== "all" && (
                <Badge variant="secondary" className="text-xs capitalize">{announcement.audience.replace("_", " ")}</Badge>
              )}
              {locationName && (
                <Badge variant="outline" className="text-xs">{locationName}</Badge>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!announcement.isRead && (
                <Button variant="ghost" size="sm" className="h-7 px-2 cursor-pointer text-xs" onClick={handleMarkRead}>
                  <CheckCheck className="w-3.5 h-3.5 mr-1" /> Mark read
                </Button>
              )}
              {canEdit && (
                <Button variant="ghost" size="sm" className="h-7 px-2 cursor-pointer" onClick={onEdit}>
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>

          <AnimatePresence>
            {expanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.15 }}
                className="overflow-hidden"
              >
                <p className="text-sm whitespace-pre-wrap text-muted-foreground pt-1">{announcement.body}</p>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center gap-3 text-xs text-muted-foreground pt-1">
            <span>Posted by {announcement.creatorName}</span>
            <span>{format(new Date(announcement._creationTime), "MMM d, yyyy")}</span>
            {announcement.expiresAt && (
              <span>Expires {format(new Date(announcement.expiresAt), "MMM d, yyyy")}</span>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

function AnnouncementsContent() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const announcements = useQuery(api.announcements.list, {});
  const locations = useQuery(api.locations.list) ?? [];
  const [dialogState, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<Announcement | null>(null);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");

  const canEdit = currentUser?.role === "admin" ||
    currentUser?.role === "corporate" ||
    currentUser?.role === "nursing" ||
    currentUser?.role === "clinical" ||
    currentUser?.role === "front_desk";
  const dialogOpen = dialogState || (linkedNew !== null && canEdit);

  const isCorporate = currentUser?.role === "corporate";
  const locationNameById = new Map(locations.map((l) => [l._id, l.name]));

  const unreadCount = announcements?.filter((a) => !a.isRead).length ?? 0;

  function openNew() { setEditItem(null); setDialogOpen(true); }
  function openEdit(a: Announcement) { setEditItem(a); setDialogOpen(true); }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Announcements</h1>
          <p className="text-muted-foreground text-sm">Community-wide staff updates</p>
        </div>
        {canEdit && (
          <Button onClick={openNew} className="cursor-pointer">
            <PlusCircle className="w-4 h-4 mr-2" /> Post Announcement
          </Button>
        )}
      </div>

      {unreadCount > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2 text-sm">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          <span className="font-medium">{unreadCount}</span>
          <span className="text-muted-foreground">unread announcement{unreadCount !== 1 ? "s" : ""}</span>
        </div>
      )}

      {announcements === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : announcements.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Megaphone /></EmptyMedia>
            <EmptyTitle>No announcements</EmptyTitle>
            <EmptyDescription>Staff announcements will appear here</EmptyDescription>
          </EmptyHeader>
          {canEdit && (
            <EmptyContent>
              <Button size="sm" onClick={openNew} className="cursor-pointer">Post Announcement</Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="space-y-3">
          {announcements.map((a) => (
            <AnnouncementCard
              key={a._id}
              announcement={a as Announcement}
              canEdit={canEdit ?? false}
              onEdit={() => openEdit(a as Announcement)}
              locationName={isCorporate && (a as Announcement).locationId ? locationNameById.get((a as Announcement).locationId!) : undefined}
            />
          ))}
        </div>
      )}

      <AnnouncementDialog open={dialogOpen} onClose={() => { setDialogOpen(false); if (linkedNew !== null) clearLinkedNew(); }} initial={editItem} />
    </div>
  );
}

export default function AnnouncementsPage() {
  return (
    <Authenticated>
      <AnnouncementsContent />
    </Authenticated>
  );
}
