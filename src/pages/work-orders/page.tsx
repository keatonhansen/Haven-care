import { useState, useRef } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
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
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { useLinkParam, useLinkedSearch } from "@/hooks/use-link-param.ts";
import {
  Plus,
  Wrench,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  UserCheck,
  CalendarClock,
  ImageIcon,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { format, isPast, parseISO } from "date-fns";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";

// ─── Constants ───────────────────────────────────────────────────────────────

export const ORDER_TYPE_OPTIONS = [
  { value: "general", label: "General Maintenance" },
  { value: "plumbing", label: "Plumbing" },
  { value: "electrical", label: "Electrical" },
  { value: "hvac", label: "HVAC" },
  { value: "housekeeping", label: "Housekeeping" },
  { value: "laundry", label: "Laundry Service" },
  { value: "phone_mount", label: "Phone Mount" },
  { value: "tv_mount", label: "TV Mount" },
] as const;

const PRIORITY_CONFIG = {
  urgent: { label: "Urgent", classes: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300", dot: "bg-red-500" },
  normal: { label: "Normal", classes: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300", dot: "bg-blue-500" },
  low: { label: "Low", classes: "bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-300", dot: "bg-green-500" },
} as const;

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

const STATUS_CONFIG = {
  open: { label: "Open", Icon: Clock, color: "text-orange-700" },
  in_progress: { label: "In Progress", Icon: Wrench, color: "text-blue-600" },
  completed: { label: "Completed", Icon: CheckCircle2, color: "text-green-700" },
  cancelled: { label: "Cancelled", Icon: XCircle, color: "text-muted-foreground" },
} as const;

type OrderWithAssignee = Doc<"work_orders"> & { assigneeName?: string | null };

// ─── Completion Dialog ────────────────────────────────────────────────────────

function CompleteDialog({
  order,
  onClose,
}: {
  order: OrderWithAssignee;
  onClose: () => void;
}) {
  const updateStatus = useMutation(api.workOrders.updateStatus);
  const [note, setNote] = useState("");
  const [billResident, setBillResident] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleComplete = async () => {
    setSaving(true);
    try {
      await updateStatus({
        id: order._id, status: "completed", completionNote: note.trim() || undefined,
        billResident: order.leadId ? billResident : undefined,
      });
      toast.success(billResident ? "Completed and sent to billing to review" : "Work order completed");
      onClose();
    } catch {
      toast.error("Failed to complete work order");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Complete Work Order</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Completion Notes <span className="text-muted-foreground text-xs">(optional)</span></Label>
            <Textarea
              rows={3}
              placeholder="Describe what was done, parts used, etc."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {order.leadId && (
            <label className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
              <Checkbox checked={billResident} onCheckedChange={(c) => setBillResident(c === true)} className="mt-0.5" />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">Bill the resident</span>
                <span className="block text-xs text-muted-foreground">
                  {order.cost !== undefined ? `Sends $${order.cost.toFixed(2)}` : "Sends the price list rate"} to billing to confirm.
                </span>
              </span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleComplete} disabled={saving} className="bg-green-700 hover:bg-green-700 text-white">
            {saving ? "Saving..." : "Mark Complete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Assign Dialog ────────────────────────────────────────────────────────────

function AssignDialog({
  order,
  onClose,
}: {
  order: OrderWithAssignee;
  onClose: () => void;
}) {
  const assign = useMutation(api.workOrders.assign);
  const users = useQuery(api.users.listAll) ?? [];
  const [assignedTo, setAssignedTo] = useState<string>(order.assignedTo ?? "none");
  const [dueDate, setDueDate] = useState(order.dueDate ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await assign({
        id: order._id,
        assignedTo: assignedTo !== "none" ? (assignedTo as Id<"users">) : undefined,
        dueDate: dueDate || undefined,
      });
      toast.success("Assignment updated");
      onClose();
    } catch {
      toast.error("Failed to update assignment");
    } finally {
      setSaving(false);
    }
  };

  const staff = users.filter((u) => u.isActive !== false);

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Assign Work Order</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Assign To</Label>
            <Select value={assignedTo} onValueChange={setAssignedTo}>
              <SelectTrigger><SelectValue placeholder="Select staff member" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {staff.map((u) => (
                  <SelectItem key={u._id} value={u._id}>
                    {u.name ?? u.email ?? "Unknown"}{u.role ? ` (${u.role})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Due Date</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── New/Edit Work Order Dialog ───────────────────────────────────────────────

type WorkOrderFormData = {
  residentName: string;
  unitNumber: string;
  orderType: Doc<"work_orders">["orderType"];
  location: string;
  priority: Doc<"work_orders">["priority"];
  description: string;
  dueDate: string;
};

const DEFAULT_FORM: WorkOrderFormData = {
  residentName: "",
  unitNumber: "",
  orderType: "general",
  location: "",
  priority: "normal",
  description: "",
  dueDate: "",
};

export function NewWorkOrderDialog({
  open,
  onClose,
  leadId,
  defaultResidentName,
  defaultUnit,
}: {
  open: boolean;
  onClose: () => void;
  leadId?: Doc<"work_orders">["leadId"];
  defaultResidentName?: string;
  defaultUnit?: string;
}) {
  const createOrder = useMutation(api.workOrders.create);
  const generateUploadUrl = useMutation(api.workOrders.generateUploadUrl);
  const users = useQuery(api.users.listAll) ?? [];
  const vendorList = useQuery(api.vendors.list, { activeOnly: true }) ?? [];
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";
  const [form, setForm] = useState<WorkOrderFormData>({
    ...DEFAULT_FORM,
    residentName: defaultResidentName ?? "",
    unitNumber: defaultUnit ?? "",
  });
  const [assignedTo, setAssignedTo] = useState<string>("none");
  const [vendorId, setVendorId] = useState<string>("none");
  const [cost, setCost] = useState<string>("");
  const [locationId, setLocationId] = useState<string>("none");
  const [saving, setSaving] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const setF = <K extends keyof WorkOrderFormData>(k: K, v: WorkOrderFormData[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setPhotoPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (!form.description.trim()) { toast.error("Description is required"); return; }
    setSaving(true);
    try {
      let photoStorageId: Id<"_storage"> | undefined;
      if (photoFile) {
        const uploadUrl = await generateUploadUrl();
        const result = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": photoFile.type },
          body: photoFile,
        });
        const { storageId } = await result.json() as { storageId: Id<"_storage"> };
        photoStorageId = storageId;
      }

      await createOrder({
        leadId,
        locationId: (!leadId && locationId !== "none" ? (locationId as Id<"locations">) : undefined),
        residentName: form.residentName || undefined,
        unitNumber: form.unitNumber || undefined,
        orderType: form.orderType,
        location: form.location || undefined,
        priority: form.priority,
        description: form.description,
        dueDate: form.dueDate || undefined,
        assignedTo: assignedTo !== "none" ? (assignedTo as Id<"users">) : undefined,
        photoStorageId,
      });
      toast.success("Work order created");
      setForm(DEFAULT_FORM);
      setAssignedTo("none");
      setVendorId("none");
      setCost("");
      setLocationId("none");
      setPhotoFile(null);
      setPhotoPreview(null);
      onClose();
    } catch {
      toast.error("Failed to create work order");
    } finally {
      setSaving(false);
    }
  };

  const staff = users.filter((u) => u.isActive !== false);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New Work Order</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Resident Name</Label>
              <Input placeholder="Jane Smith" value={form.residentName} onChange={(e) => setF("residentName", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Unit / Room</Label>
              <Input placeholder="101" value={form.unitNumber} onChange={(e) => setF("unitNumber", e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Order Type</Label>
              <Select value={form.orderType} onValueChange={(v) => setF("orderType", v as Doc<"work_orders">["orderType"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ORDER_TYPE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={form.priority} onValueChange={(v) => setF("priority", v as Doc<"work_orders">["priority"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="normal">Normal</SelectItem>
                  <SelectItem value="urgent">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Location / Area</Label>
            <Input placeholder="Room 101, bathroom" value={form.location} onChange={(e) => setF("location", e.target.value)} />
          </div>
          {isCorporate && !leadId && (
            <div className="space-y-1.5">
              <Label>Facility Location *</Label>
              <Select value={locationId} onValueChange={setLocationId}>
                <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Select a location...</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Description <span className="text-destructive">*</span></Label>
            <Textarea
              placeholder="Describe the issue or request in detail..."
              rows={3}
              value={form.description}
              onChange={(e) => setF("description", e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Assign To</Label>
              <Select value={assignedTo} onValueChange={setAssignedTo}>
                <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unassigned</SelectItem>
                  {staff.map((u) => (
                    <SelectItem key={u._id} value={u._id}>
                      {u.name ?? u.email ?? "Staff"}{u.role ? ` (${u.role})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Due Date</Label>
              <Input type="date" value={form.dueDate} onChange={(e) => setF("dueDate", e.target.value)} />
            </div>
          </div>

          {/* Vendor & Cost */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Vendor</Label>
              <Select value={vendorId} onValueChange={setVendorId}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {vendorList.map((v) => (
                    <SelectItem key={v._id} value={v._id}>{v.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Cost ($)</Label>
              <Input
                type="number"
                placeholder="0.00"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </div>
          </div>

          {/* Photo upload */}
          <div className="space-y-1.5">
            <Label>Photo (optional)</Label>
            {photoPreview ? (
              <div className="relative w-full">
                <img src={photoPreview} alt="Preview" className="w-full max-h-40 object-cover rounded-lg border" />
                <button
                  onClick={() => { setPhotoFile(null); setPhotoPreview(null); }}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileRef.current?.click()}
                className="flex items-center justify-center gap-2 w-full h-20 border-2 border-dashed rounded-lg text-sm text-muted-foreground hover:bg-muted/50 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                Attach photo of the issue
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoChange} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? "Submitting..." : "Submit Work Order"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Work Order Card ──────────────────────────────────────────────────────────

export function WorkOrderCard({ order }: { order: OrderWithAssignee }) {
  const updateStatus = useMutation(api.workOrders.updateStatus);
  const removeOrder = useMutation(api.workOrders.remove);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { confirm, ConfirmDialog } = useConfirm();

  const priority = PRIORITY_CONFIG[order.priority];
  const statusCfg = STATUS_CONFIG[order.status];
  const StatusIcon = statusCfg.Icon;
  const typeLabel = ORDER_TYPE_OPTIONS.find((o) => o.value === order.orderType)?.label ?? order.orderType;

  const isOverdue = order.dueDate && order.status !== "completed" && order.status !== "cancelled"
    && isPast(parseISO(order.dueDate));

  const handleStatusChange = async (s: Doc<"work_orders">["status"]) => {
    if (s === "completed") { setCompleteOpen(true); return; }
    try {
      await updateStatus({ id: order._id, status: s });
      toast.success(`Status updated to ${STATUS_CONFIG[s].label}`);
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({ title: "Delete this work order?", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await removeOrder({ id: order._id });
      toast.success("Work order deleted");
    } catch {
      toast.error("Failed to delete");
    }
  };

  return (
    <>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {/* Priority stripe */}
          <div className={`h-1 ${order.priority === "urgent" ? "bg-red-500" : order.priority === "normal" ? "bg-blue-500" : "bg-green-500"}`} />

          <div className="p-4 space-y-3">
            {/* Header row */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{typeLabel}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${priority.classes}`}>
                    <span className={`inline-block w-1.5 h-1.5 rounded-full ${priority.dot} mr-1 align-middle`} />
                    {priority.label}
                  </span>
                  {isOverdue && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200 dark:bg-red-900/30 dark:text-red-300 font-medium flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> Overdue
                    </span>
                  )}
                </div>
                {(order.residentName || order.unitNumber) && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {order.residentName}{order.unitNumber ? ` · Room ${order.unitNumber}` : ""}
                  </p>
                )}
                {order.location && <p className="text-xs text-muted-foreground">{order.location}</p>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <StatusIcon className={`w-4 h-4 ${statusCfg.color}`} />
                <span className={`text-xs font-medium ${statusCfg.color}`}>{statusCfg.label}</span>
              </div>
            </div>

            {/* Description */}
            <p className="text-sm text-foreground/80 line-clamp-2">{order.description}</p>

            {/* Meta row */}
            <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
              <span>{format(new Date(order._creationTime), "MMM d, h:mm a")}</span>
              {order.assigneeName && (
                <span className="flex items-center gap-1">
                  <UserCheck className="w-3 h-3" /> {order.assigneeName}
                </span>
              )}
              {order.dueDate && (
                <span className={`flex items-center gap-1 ${isOverdue ? "text-red-700 font-medium" : ""}`}>
                  <CalendarClock className="w-3 h-3" /> Due {format(parseISO(order.dueDate), "MMM d")}
                </span>
              )}
            </div>

            {/* Expanded section */}
            {expanded && (
              <div className="space-y-2 pt-1 border-t">
                {order.completionNote && (
                  <div className="text-xs bg-green-50 dark:bg-green-900/20 rounded-lg p-2.5 text-green-800 dark:text-green-200">
                    <span className="font-semibold">Completion note: </span>{order.completionNote}
                  </div>
                )}
                {order.completedAt && (
                  <p className="text-xs text-muted-foreground">
                    Completed {format(new Date(order.completedAt), "MMM d, yyyy h:mm a")}
                  </p>
                )}
              </div>
            )}

            {/* Action row */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex gap-1.5 flex-wrap">
                {order.status === "open" && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => handleStatusChange("in_progress")}>
                    Start
                  </Button>
                )}
                {order.status === "in_progress" && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs text-green-700 hover:text-green-700" onClick={() => handleStatusChange("completed")}>
                    Complete
                  </Button>
                )}
                {(order.status === "open" || order.status === "in_progress") && (
                  <>
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAssignOpen(true)}>
                      {order.assignedTo ? "Reassign" : "Assign"}
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={() => handleStatusChange("cancelled")}>
                      Cancel
                    </Button>
                  </>
                )}
                {(order.status === "completed" || order.status === "cancelled") && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-muted-foreground"
                    onClick={handleDelete}
                  >
                    Delete
                  </Button>
                )}
              </div>
              {(order.completionNote || order.completedAt) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-muted-foreground"
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {completeOpen && <CompleteDialog order={order} onClose={() => setCompleteOpen(false)} />}
      {assignOpen && <AssignDialog order={order} onClose={() => setAssignOpen(false)} />}
      {ConfirmDialog}
    </>
  );
}

// ─── KPI Card ─────────────────────────────────────────────────────────────────

function KpiCard({ label, value, color }: { label: string; value: number | undefined; color: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className={`text-2xl font-bold ${color}`}>{value ?? "—"}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
      </CardContent>
    </Card>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function WorkOrdersPage() {
  const [statusFilter, setStatusFilter] = useState<Doc<"work_orders">["status"] | "all">("open");
  const [search, setSearch] = useLinkedSearch();
  const [dialogState, setDialogOpen] = useState(false);
  const [linkedNew, clearLinkedNew] = useLinkParam("new");
  const dialogOpen = dialogState || linkedNew !== null;
  const [locationFilter, setLocationFilter] = useState("all");

  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";

  const summary = useQuery(api.workOrders.getSummary);
  const orders = useQuery(api.workOrders.list, {
    limit: 100,
    locationId: isCorporate && locationFilter !== "all" ? (locationFilter as Id<"locations">) : undefined,
  }) as OrderWithAssignee[] | undefined;

  // Client-side filtering
  const filtered = orders?.filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        o.description.toLowerCase().includes(q) ||
        o.residentName?.toLowerCase().includes(q) ||
        o.unitNumber?.toLowerCase().includes(q) ||
        o.location?.toLowerCase().includes(q) ||
        ORDER_TYPE_OPTIONS.find((t) => t.value === o.orderType)?.label.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const urgentOpen = orders?.filter((o) => o.priority === "urgent" && o.status === "open") ?? [];

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-4xl mx-auto p-6 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <h1 className="text-xl font-bold">Work Orders</h1>
            <p className="text-sm text-muted-foreground">Maintenance requests and service work orders</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            {isCorporate && (
              <Select value={locationFilter} onValueChange={setLocationFilter}>
                <SelectTrigger className="w-40"><SelectValue placeholder="All Locations" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Locations</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button onClick={() => setDialogOpen(true)} className="flex-1 sm:flex-none">
              <Plus className="w-4 h-4 mr-1.5" /> New Order
            </Button>
          </div>
        </div>

        {/* Urgent alert */}
        {urgentOpen.length > 0 && (
          <div className="flex items-center gap-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg p-3 text-sm">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            <span className="text-red-700 dark:text-red-300 font-medium">
              {urgentOpen.length} urgent work order{urgentOpen.length > 1 ? "s" : ""} open and need attention
            </span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard label="Open" value={summary?.open} color="text-orange-700" />
          <KpiCard label="In Progress" value={summary?.inProgress} color="text-blue-600" />
          <KpiCard label="Urgent" value={summary?.urgent} color="text-red-700" />
          <KpiCard label="Overdue" value={summary?.overdue} color={summary?.overdue ? "text-red-700" : "text-muted-foreground"} />
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by resident, type, location..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Status tabs */}
        <div className="flex gap-2 flex-wrap">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-colors cursor-pointer ${
                statusFilter === tab.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "hover:bg-accent border-border"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Orders list */}
        {filtered === undefined && (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full" />
            ))}
          </div>
        )}

        {filtered?.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Wrench /></EmptyMedia>
              <EmptyTitle>No work orders</EmptyTitle>
              <EmptyDescription>
                {search ? "No work orders match your search." : statusFilter === "all"
                  ? "No work orders yet — create the first one."
                  : `No ${statusFilter.replace("_", " ")} work orders.`}
              </EmptyDescription>
            </EmptyHeader>
            {!search && (
              <EmptyContent>
                <Button size="sm" onClick={() => setDialogOpen(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1" /> Create Work Order
                </Button>
              </EmptyContent>
            )}
          </Empty>
        )}

        <div className="space-y-3">
          {filtered?.map((order) => (
            <WorkOrderCard key={order._id} order={order} />
          ))}
        </div>
      </div>

      <NewWorkOrderDialog open={dialogOpen} onClose={() => { setDialogOpen(false); if (linkedNew !== null) clearLinkedNew(); }} />
    </div>
  );
}
