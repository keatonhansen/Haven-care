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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { toast } from "sonner";
import {
  Plus, ListTodo, CheckCircle2, Clock, AlertTriangle,
  Pencil, Trash2, User, CalendarDays, Flag, ChevronDown,
  CircleDot, CircleCheck, Ban, Layers, MessageSquare, HandHelping, Repeat, Send,
} from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { format, isPast, isToday } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { useLinkParam } from "@/hooks/use-link-param.ts";

type Task = Doc<"tasks">;
type Status = Task["status"];
type Priority = Task["priority"];
type Recurrence = NonNullable<Task["recurrence"]>;

const RECURRENCE_LABELS: Record<Recurrence, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

const PRIORITY_CONFIG: Record<Priority, { label: string; color: string; icon: string }> = {
  urgent: { label: "Urgent", color: "text-red-700 bg-red-50 dark:bg-red-950 dark:text-red-400", icon: "🔴" },
  normal: { label: "Normal", color: "text-blue-600 bg-blue-50 dark:bg-blue-950 dark:text-blue-400", icon: "🔵" },
  low:    { label: "Low",    color: "text-gray-600 bg-gray-100 dark:bg-gray-800 dark:text-gray-400", icon: "⚪" },
};

const STATUS_CONFIG: Record<Status, { label: string; color: string; Icon: React.ElementType }> = {
  todo:        { label: "To Do",       color: "text-muted-foreground", Icon: ListTodo },
  in_progress: { label: "In Progress", color: "text-blue-600",         Icon: CircleDot },
  done:        { label: "Done",        color: "text-green-700",         Icon: CircleCheck },
  cancelled:   { label: "Cancelled",   color: "text-muted-foreground", Icon: Ban },
};

function dueDateLabel(date?: string) {
  if (!date) return null;
  const d = new Date(date + "T00:00:00");
  if (isToday(d)) return { text: "Due today", cls: "text-orange-700 font-semibold" };
  if (isPast(d)) return { text: `Overdue · ${format(d, "MMM d")}`, cls: "text-red-700 font-semibold" };
  return { text: `Due ${format(d, "MMM d")}`, cls: "text-muted-foreground" };
}

// ─── Task Form Dialog ──────────────────────────────────────────────────────────

type TaskFormProps = {
  users: Doc<"users">[];
  leads: Doc<"leads">[];
  initial?: Partial<Task>;
  defaultLeadId?: Id<"leads">;
  onClose: () => void;
  onSave: (data: {
    title: string;
    description?: string;
    priority: Priority;
    dueDate?: string;
    assignedTo?: Id<"users">;
    leadId?: Id<"leads">;
    recurrence?: Recurrence;
  }) => Promise<void>;
};

function TaskFormDialog({ users, leads, initial, defaultLeadId, onClose, onSave }: TaskFormProps) {
  const [form, setForm] = useState({
    title: initial?.title ?? "",
    description: initial?.description ?? "",
    priority: initial?.priority ?? "normal" as Priority,
    dueDate: initial?.dueDate ?? "",
    assignedTo: initial?.assignedTo ?? "" as Id<"users"> | "",
    leadId: initial?.leadId ?? defaultLeadId ?? "" as Id<"leads"> | "",
    recurrence: initial?.recurrence ?? "" as Recurrence | "",
  });
  const [saving, setSaving] = useState(false);
  const sf = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast.error("Title is required"); return; }
    setSaving(true);
    try {
      await onSave({
        title: form.title.trim(),
        description: form.description || undefined,
        priority: form.priority,
        dueDate: form.dueDate || undefined,
        assignedTo: form.assignedTo || undefined,
        leadId: form.leadId || undefined,
        recurrence: form.recurrence || undefined,
      });
      onClose();
    } catch {
      toast.error("Failed to save task");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Task" : "New Task"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Title *</Label>
            <Input value={form.title} onChange={(e) => sf("title", e.target.value)} placeholder="Task title..." autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Description</Label>
            <Textarea value={form.description} onChange={(e) => sf("description", e.target.value)} placeholder="Optional details..." rows={2} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Priority</Label>
              <Select value={form.priority} onValueChange={(v) => sf("priority", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="urgent">🔴 Urgent</SelectItem>
                  <SelectItem value="normal">🔵 Normal</SelectItem>
                  <SelectItem value="low">⚪ Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Due Date</Label>
              <Input type="date" value={form.dueDate} onChange={(e) => sf("dueDate", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Assigned To</Label>
              <Select value={form.assignedTo} onValueChange={(v) => sf("assignedTo", v)}>
                <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {users.filter(u => u.isActive !== false).map((u) => (
                    <SelectItem key={u._id} value={u._id}>{u.name ?? u.email ?? "Unknown"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Linked Resident</Label>
              <Select value={form.leadId} onValueChange={(v) => sf("leadId", v)}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {leads.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.firstName} {l.lastName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label className="text-xs flex items-center gap-1"><Repeat className="w-3 h-3" />Repeat</Label>
              <Select value={form.recurrence || "none"} onValueChange={(v) => sf("recurrence", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Does not repeat" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Does not repeat</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">A fresh copy is created automatically when this task is marked done.</p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Task Comments Dialog ──────────────────────────────────────────────────────

function TaskCommentsDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const comments = useQuery(api.tasks.listComments, { taskId: task._id });
  const addComment = useMutation(api.tasks.addComment);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!body.trim()) return;
    setSending(true);
    try {
      await addComment({ taskId: task._id, body: body.trim() });
      setBody("");
    } catch {
      toast.error("Failed to add comment");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><MessageSquare className="w-4 h-4" />{task.title}</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto space-y-3 py-1 min-h-32">
          {comments === undefined ? (
            <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : comments.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No comments yet. Add one to coordinate with your team.</p>
          ) : (
            comments.map((c) => (
              <div key={c._id} className="rounded-lg bg-muted/50 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{c.authorName}</span>
                  <span className="text-[10px] text-muted-foreground">{format(new Date(c._creationTime), "MMM d, h:mm a")}</span>
                </div>
                <p className="text-sm mt-0.5 whitespace-pre-wrap">{c.body}</p>
              </div>
            ))
          )}
        </div>
        <div className="flex gap-2 pt-2 border-t">
          <Input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment..."
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSend(); } }}
          />
          <Button size="icon" onClick={handleSend} disabled={sending || !body.trim()}><Send className="w-4 h-4" /></Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Task Row ──────────────────────────────────────────────────────────────────

function TaskRow({
  task,
  users,
  leads,
  currentUser,
  onEdit,
}: {
  task: Task;
  users: Doc<"users">[];
  leads: Doc<"leads">[];
  currentUser: Doc<"users">;
  onEdit: (t: Task) => void;
}) {
  const updateTask = useMutation(api.tasks.update);
  const removeTask = useMutation(api.tasks.remove);
  const claimTask = useMutation(api.tasks.claim);
  const commentCount = useQuery(api.tasks.listComments, { taskId: task._id })?.length ?? 0;
  const [showComments, setShowComments] = useState(false);
  const isDone = task.status === "done";
  const isCancelled = task.status === "cancelled";
  const due = dueDateLabel(task.dueDate);
  const assignee = task.assignedTo ? users.find((u) => u._id === task.assignedTo) : null;
  const resident = task.leadId ? leads.find((l) => l._id === task.leadId) : null;
  const { color: prioColor } = PRIORITY_CONFIG[task.priority];
  const statusCfg = STATUS_CONFIG[task.status];

  const toggleDone = async () => {
    const next = isDone ? "todo" : "done";
    try {
      await updateTask({ id: task._id, status: next });
      if (next === "done" && task.recurrence) {
        toast.success(`Task completed. Next ${RECURRENCE_LABELS[task.recurrence].toLowerCase()} occurrence created.`);
      }
    } catch {
      toast.error("Failed to update task");
    }
  };

  const handleClaim = async () => {
    try {
      await claimTask({ id: task._id });
      toast.success("Task claimed — it's now assigned to you");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to claim task");
    }
  };

  const handleDelete = async () => {
    try {
      await removeTask({ id: task._id });
      toast.success("Task deleted");
    } catch {
      toast.error("Failed to delete task");
    }
  };

  return (
    <div className={cn(
      "group flex items-start gap-3 px-4 py-3 border-b last:border-b-0 hover:bg-muted/30 transition-colors",
      (isDone || isCancelled) && "opacity-50"
    )}>
      {/* Checkbox */}
      <Checkbox
        checked={isDone}
        onCheckedChange={toggleDone}
        className="mt-0.5 shrink-0"
        disabled={isCancelled}
      />

      {/* Content */}
      <div className="flex-1 min-w-0 space-y-0.5">
        <p className={cn("text-sm font-medium", isDone && "line-through text-muted-foreground")}>{task.title}</p>
        {task.description && (
          <p className="text-xs text-muted-foreground line-clamp-1">{task.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
          {/* Priority badge */}
          <span className={cn("text-xs px-1.5 py-0.5 rounded font-medium", prioColor)}>
            {PRIORITY_CONFIG[task.priority].icon} {PRIORITY_CONFIG[task.priority].label}
          </span>
          {/* Status */}
          <span className={cn("flex items-center gap-1 text-xs", statusCfg.color)}>
            <statusCfg.Icon className="w-3 h-3" />{statusCfg.label}
          </span>
          {/* Recurrence */}
          {task.recurrence && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Repeat className="w-3 h-3" />{RECURRENCE_LABELS[task.recurrence]}
            </span>
          )}
          {/* Due date */}
          {due && (
            <span className={cn("flex items-center gap-1 text-xs", due.cls)}>
              <CalendarDays className="w-3 h-3" />{due.text}
            </span>
          )}
          {/* Assignee */}
          {assignee ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <User className="w-3 h-3" />{assignee.name ?? assignee.email}
            </span>
          ) : (
            <button onClick={handleClaim} className="flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer">
              <HandHelping className="w-3 h-3" />Claim this task
            </button>
          )}
          {/* Resident link */}
          {resident && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Layers className="w-3 h-3" />{resident.firstName} {resident.lastName}
            </span>
          )}
          {/* Comments */}
          <button onClick={() => setShowComments(true)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary cursor-pointer">
            <MessageSquare className="w-3 h-3" />{commentCount > 0 ? commentCount : "Comment"}
          </button>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button variant="ghost" size="sm" onClick={() => onEdit(task)}><Pencil className="w-3.5 h-3.5" /></Button>
        <Button variant="ghost" size="sm" onClick={handleDelete}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>
      </div>

      {showComments && <TaskCommentsDialog task={task} onClose={() => setShowComments(false)} />}
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

const VIEWS = ["all", "mine", "unassigned"] as const;
type View = typeof VIEWS[number];

export default function TasksPage() {
  const allTasks = useQuery(api.tasks.list, {});
  const myTasks = useQuery(api.tasks.getMyTasks, {});
  const stats = useQuery(api.tasks.getStats, {});
  const users = useQuery(api.users.list) ?? [];
  const leads = useQuery(api.leads.list, {}) ?? [];
  const currentUser = useQuery(api.users.getCurrentUser);
  const createTask = useMutation(api.tasks.create);
  const updateTask = useMutation(api.tasks.update);

  const [view, setView] = useState<View>("all");
  const [statusFilter, setStatusFilter] = useState<Status | "active" | "all">("active");
  const [priorityFilter, setPriorityFilter] = useState<Priority | "all">("all");
  const [search, setSearch] = useState("");
  const [showFormState, setShowForm] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const showForm = showFormState || linkedNew !== null;
  const [editTask, setEditTask] = useState<Task | null>(null);

  if (!allTasks || !currentUser || !stats) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-4 gap-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const baseList = view === "mine" ? (myTasks ?? []) : view === "unassigned" ? allTasks.filter((t) => !t.assignedTo) : allTasks;

  const filtered = baseList.filter((t) => {
    if (statusFilter === "active" && (t.status === "done" || t.status === "cancelled")) return false;
    if (statusFilter !== "active" && statusFilter !== "all" && t.status !== statusFilter) return false;
    if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return t.title.toLowerCase().includes(q) || t.description?.toLowerCase().includes(q);
    }
    return true;
  });

  const handleCreate = async (data: Parameters<typeof createTask>[0]) => {
    await createTask({ ...data, assignedTo: (data.assignedTo as string) === "none" ? undefined : data.assignedTo, leadId: (data.leadId as string) === "none" ? undefined : data.leadId });
    toast.success("Task created");
  };

  const handleUpdate = async (data: Parameters<typeof createTask>[0]) => {
    if (!editTask) return;
    await updateTask({ id: editTask._id, ...data, assignedTo: (data.assignedTo as string) === "none" ? undefined : data.assignedTo, leadId: (data.leadId as string) === "none" ? undefined : data.leadId });
    toast.success("Task updated");
  };

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">Tasks</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Track and manage staff tasks</p>
          </div>
          <Button onClick={() => setShowForm(true)}>
            <Plus className="w-4 h-4 mr-1" /> New Task
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "To Do",       value: stats.todo,        icon: ListTodo,       color: "text-foreground" },
            { label: "In Progress", value: stats.in_progress, icon: Clock,          color: "text-blue-600" },
            { label: "Overdue",     value: stats.overdue,     icon: AlertTriangle,  color: "text-red-700" },
            { label: "Urgent",      value: stats.urgent,      icon: Flag,           color: "text-orange-700" },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="bg-muted/50 rounded-xl p-4 flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-background flex items-center justify-center shrink-0">
                <Icon className={cn("w-4 h-4", color)} />
              </div>
              <div>
                <p className="text-xl font-bold leading-none">{value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 items-center">
          {/* View toggle */}
          <div className="flex rounded-lg border overflow-hidden">
            {VIEWS.map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer",
                  view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                )}
              >
                {v === "mine" ? "My Tasks" : v === "unassigned" ? "Unassigned" : "All"}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-40 max-w-xs">
            <Input
              className="pl-8 h-8 text-sm"
              placeholder="Search tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
            <SelectTrigger className="w-36 h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="todo">To Do</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="done">Done</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={priorityFilter} onValueChange={(v) => setPriorityFilter(v as typeof priorityFilter)}>
            <SelectTrigger className="w-32 h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All priorities</SelectItem>
              <SelectItem value="urgent">🔴 Urgent</SelectItem>
              <SelectItem value="normal">🔵 Normal</SelectItem>
              <SelectItem value="low">⚪ Low</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Task list */}
        {filtered.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><ListTodo /></EmptyMedia>
              <EmptyTitle>No tasks found</EmptyTitle>
              <EmptyDescription>
                {statusFilter === "active" ? "All tasks are done or no tasks exist yet." : "Try adjusting your filters."}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setShowForm(true)}><Plus className="w-4 h-4 mr-1" />New Task</Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="rounded-xl border overflow-hidden bg-card">
            <div className="px-4 py-2 border-b bg-muted/30 flex items-center justify-between">
              <p className="text-xs text-muted-foreground font-medium">{filtered.length} task{filtered.length !== 1 ? "s" : ""}</p>
              <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
            {filtered.map((task) => (
              <TaskRow
                key={task._id}
                task={task}
                users={users}
                leads={leads}
                currentUser={currentUser}
                onEdit={setEditTask}
              />
            ))}
          </div>
        )}
      </div>

      {/* Dialogs */}
      {showForm && (
        <TaskFormDialog
          users={users}
          leads={leads}
          onClose={() => { setShowForm(false); if (linkedNew !== null) clearLinkedNew(); }}
          onSave={handleCreate}
        />
      )}
      {editTask && (
        <TaskFormDialog
          users={users}
          leads={leads}
          initial={editTask}
          onClose={() => setEditTask(null)}
          onSave={handleUpdate}
        />
      )}
    </div>
  );
}
