import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { toast } from "sonner";
import {
  Plus, ListTodo, Pencil, Trash2, User,
  CalendarDays, CircleDot, CircleCheck, Ban, AlertTriangle,
} from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { format, isPast, isToday } from "date-fns";
import { cn } from "@/lib/utils.ts";

type Task = Doc<"tasks">;
type Priority = Task["priority"];
type Status = Task["status"];

const PRIORITY_CONFIG: Record<Priority, { label: string; color: string }> = {
  urgent: { label: "Urgent", color: "text-red-700 bg-red-50 dark:bg-red-950 dark:text-red-400" },
  normal: { label: "Normal", color: "text-blue-600 bg-blue-50 dark:bg-blue-950 dark:text-blue-400" },
  low:    { label: "Low",    color: "text-gray-600 bg-gray-100 dark:bg-gray-800 dark:text-gray-400" },
};

const STATUS_CONFIG: Record<Status, { label: string; Icon: React.ElementType; color: string }> = {
  todo:        { label: "To Do",       Icon: ListTodo,    color: "text-muted-foreground" },
  in_progress: { label: "In Progress", Icon: CircleDot,   color: "text-blue-600" },
  done:        { label: "Done",        Icon: CircleCheck, color: "text-green-700" },
  cancelled:   { label: "Cancelled",   Icon: Ban,         color: "text-muted-foreground" },
};

function dueDateLabel(date?: string) {
  if (!date) return null;
  const d = new Date(date + "T00:00:00");
  if (isToday(d)) return { text: "Due today", cls: "text-orange-700 font-semibold" };
  if (isPast(d)) return { text: `Overdue · ${format(d, "MMM d")}`, cls: "text-red-700 font-semibold" };
  return { text: `Due ${format(d, "MMM d")}`, cls: "text-muted-foreground" };
}

function TaskFormDialog({
  users,
  leadId,
  initial,
  onClose,
  onSave,
}: {
  users: Doc<"users">[];
  leadId: Id<"leads">;
  initial?: Task;
  onClose: () => void;
  onSave: (d: {
    title: string; description?: string; priority: Priority;
    dueDate?: string; assignedTo?: Id<"users">; status?: Status;
  }) => Promise<void>;
}) {
  const [form, setForm] = useState({
    title: initial?.title ?? "",
    description: initial?.description ?? "",
    priority: initial?.priority ?? "normal" as Priority,
    dueDate: initial?.dueDate ?? "",
    assignedTo: initial?.assignedTo ?? "" as Id<"users"> | "",
    status: initial?.status ?? "todo" as Status,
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
        assignedTo: (form.assignedTo === "" || (form.assignedTo as string) === "none") ? undefined : form.assignedTo as Id<"users">,
        status: form.status,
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
          <DialogTitle>{initial ? "Edit Task" : "Add Task"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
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
            {initial && (
              <div className="space-y-1.5">
                <Label className="text-xs">Status</Label>
                <Select value={form.status} onValueChange={(v) => sf("status", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todo">To Do</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="done">Done</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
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

export default function ResidentTasksTab({ leadId }: { leadId: Id<"leads"> }) {
  const tasks = useQuery(api.tasks.list, { leadId });
  const users = useQuery(api.users.list) ?? [];
  const createTask = useMutation(api.tasks.create);
  const updateTask = useMutation(api.tasks.update);
  const removeTask = useMutation(api.tasks.remove);

  const [showForm, setShowForm] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [filter, setFilter] = useState<"active" | "all">("active");

  if (tasks === undefined) return <Skeleton className="h-40 w-full" />;

  const filtered = filter === "active"
    ? tasks.filter((t) => t.status !== "done" && t.status !== "cancelled")
    : tasks;

  const handleCreate = async (data: Parameters<typeof createTask>[0]) => {
    await createTask({ ...data, leadId });
    toast.success("Task added");
  };

  const handleUpdate = async (data: Omit<Parameters<typeof updateTask>[0], "id">) => {
    if (!editTask) return;
    await updateTask({ id: editTask._id, ...data });
    toast.success("Task updated");
  };

  const toggleDone = async (task: Task) => {
    const next = task.status === "done" ? "todo" : "done";
    try { await updateTask({ id: task._id, status: next }); }
    catch { toast.error("Failed to update"); }
  };

  const handleDelete = async (id: Id<"tasks">) => {
    try { await removeTask({ id }); toast.success("Task removed"); }
    catch { toast.error("Failed to remove task"); }
  };

  const overdueCount = tasks.filter(
    (t) => t.dueDate && t.dueDate < new Date().toISOString().slice(0, 10) && t.status !== "done" && t.status !== "cancelled"
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Tasks</h3>
          {overdueCount > 0 && (
            <span className="flex items-center gap-1 text-xs text-red-700 font-medium">
              <AlertTriangle className="w-3.5 h-3.5" />{overdueCount} overdue
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border overflow-hidden">
            {(["active", "all"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setFilter(v)}
                className={cn(
                  "px-3 py-1 text-xs font-medium capitalize transition-colors cursor-pointer",
                  filter === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                )}
              >
                {v === "active" ? "Active" : "All"}
              </button>
            ))}
          </div>
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="w-4 h-4 mr-1" /> Add Task
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ListTodo /></EmptyMedia>
            <EmptyTitle>No tasks</EmptyTitle>
            <EmptyDescription>{filter === "active" ? "All tasks are complete." : "No tasks have been added yet."}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setShowForm(true)}><Plus className="w-4 h-4 mr-1" />Add Task</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="rounded-xl border overflow-hidden bg-card">
          {filtered.map((task) => {
            const isDone = task.status === "done";
            const isCancelled = task.status === "cancelled";
            const due = dueDateLabel(task.dueDate);
            const assignee = task.assignedTo ? users.find((u) => u._id === task.assignedTo) : null;
            const statusCfg = STATUS_CONFIG[task.status];
            const { color: prioColor } = PRIORITY_CONFIG[task.priority];

            return (
              <div
                key={task._id}
                className={cn(
                  "group flex items-start gap-3 px-4 py-3 border-b last:border-b-0 hover:bg-muted/30 transition-colors",
                  (isDone || isCancelled) && "opacity-50"
                )}
              >
                <Checkbox
                  checked={isDone}
                  onCheckedChange={() => toggleDone(task)}
                  className="mt-0.5 shrink-0"
                  disabled={isCancelled}
                />
                <div className="flex-1 min-w-0 space-y-0.5">
                  <p className={cn("text-sm font-medium", isDone && "line-through text-muted-foreground")}>{task.title}</p>
                  {task.description && <p className="text-xs text-muted-foreground line-clamp-1">{task.description}</p>}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                    <span className={cn("text-xs px-1.5 py-0.5 rounded font-medium", prioColor)}>
                      {PRIORITY_CONFIG[task.priority].label}
                    </span>
                    <span className={cn("flex items-center gap-1 text-xs", statusCfg.color)}>
                      <statusCfg.Icon className="w-3 h-3" />{statusCfg.label}
                    </span>
                    {due && (
                      <span className={cn("flex items-center gap-1 text-xs", due.cls)}>
                        <CalendarDays className="w-3 h-3" />{due.text}
                      </span>
                    )}
                    {assignee && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <User className="w-3 h-3" />{assignee.name ?? assignee.email}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button variant="ghost" size="sm" onClick={() => setEditTask(task)}><Pencil className="w-3.5 h-3.5" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDelete(task._id)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showForm && (
        <TaskFormDialog users={users} leadId={leadId} onClose={() => setShowForm(false)} onSave={handleCreate} />
      )}
      {editTask && (
        <TaskFormDialog users={users} leadId={leadId} initial={editTask} onClose={() => setEditTask(null)} onSave={handleUpdate} />
      )}
    </div>
  );
}
