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
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs.tsx";
import { toast } from "sonner";
import {
  Plus, Phone, Mail, Globe, MapPin, Star, Pencil, Trash2,
  Building2, Wrench, Zap, Wind, Leaf, Bug, SprayCan, Shield,
  Monitor, MoreHorizontal, CheckCircle2, ChevronDown,
  Receipt, TrendingUp, RefreshCcw, Clock,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { format, parseISO } from "date-fns";
import { motion } from "motion/react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { RECURRENCE_LABELS } from "@/convex/workOrderTemplates.ts";
import { ORDER_TYPE_LABELS } from "@/convex/workOrders.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import VendorReviews from "./_components/vendor-reviews.tsx";

// ─── Constants ───────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<string, string> = {
  plumbing: "Plumbing", electrical: "Electrical", hvac: "HVAC",
  general: "General", landscaping: "Landscaping", pest_control: "Pest Control",
  cleaning: "Cleaning", security: "Security", it: "IT / Tech", other: "Other",
};

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  plumbing: <Wrench className="w-4 h-4" />,
  electrical: <Zap className="w-4 h-4" />,
  hvac: <Wind className="w-4 h-4" />,
  general: <Building2 className="w-4 h-4" />,
  landscaping: <Leaf className="w-4 h-4" />,
  pest_control: <Bug className="w-4 h-4" />,
  cleaning: <SprayCan className="w-4 h-4" />,
  security: <Shield className="w-4 h-4" />,
  it: <Monitor className="w-4 h-4" />,
  other: <MoreHorizontal className="w-4 h-4" />,
};

const CATEGORY_COLORS: Record<string, string> = {
  plumbing: "bg-blue-100 text-blue-700",
  electrical: "bg-yellow-100 text-yellow-700",
  hvac: "bg-cyan-100 text-cyan-700",
  general: "bg-gray-100 text-gray-700",
  landscaping: "bg-green-100 text-green-800",
  pest_control: "bg-orange-100 text-orange-700",
  cleaning: "bg-purple-100 text-purple-700",
  security: "bg-red-100 text-red-700",
  it: "bg-indigo-100 text-indigo-700",
  other: "bg-stone-100 text-stone-700",
};

// ─── Vendor Form ─────────────────────────────────────────────────────────────

type VendorCategory = Doc<"vendors">["category"];

function VendorForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: Partial<Doc<"vendors">>;
  onSave: (data: Omit<Doc<"vendors">, "_id" | "_creationTime" | "createdBy" | "isActive">) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<VendorCategory>(initial?.category ?? "general");
  const [contactName, setContactName] = useState(initial?.contactName ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [website, setWebsite] = useState(initial?.website ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [isPreferred, setIsPreferred] = useState(initial?.isPreferred ?? false);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) { toast.error("Vendor name is required"); return; }
    setSaving(true);
    try {
      await onSave({ name, category, contactName: contactName || undefined, phone: phone || undefined, email: email || undefined, website: website || undefined, address: address || undefined, notes: notes || undefined, isPreferred });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pt-1">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label className="text-xs">Vendor Name *</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ABC Plumbing Co." className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Category</Label>
          <Select value={category} onValueChange={(v) => setCategory(v as VendorCategory)}>
            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Contact Name</Label>
          <Input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="John Smith" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Phone</Label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(435) 555-0100" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Email</Label>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contact@vendor.com" className="h-8 text-sm" type="email" />
        </div>
        <div>
          <Label className="text-xs">Website</Label>
          <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://vendor.com" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Address</Label>
          <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="123 Main St" className="h-8 text-sm" />
        </div>
        <div className="col-span-2">
          <Label className="text-xs">Notes</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Any special notes…" className="text-sm" />
        </div>
        <div className="col-span-2 flex items-center gap-2">
          <Switch checked={isPreferred} onCheckedChange={setIsPreferred} id="preferred-switch" />
          <Label htmlFor="preferred-switch" className="text-sm cursor-pointer">Mark as preferred vendor</Label>
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save Vendor"}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

// ─── Template Form ────────────────────────────────────────────────────────────

type TemplateDoc = Doc<"work_order_templates"> & { vendorName?: string | null };
type TemplateRecurrence = Doc<"work_order_templates">["recurrence"];
type TemplateOrderType = Doc<"work_order_templates">["orderType"];
type TemplatePriority = Doc<"work_order_templates">["priority"];

function TemplateForm({
  initial,
  vendors,
  onSave,
  onCancel,
}: {
  initial?: Partial<TemplateDoc>;
  vendors: Doc<"vendors">[];
  onSave: (data: Partial<TemplateDoc>) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [orderType, setOrderType] = useState<TemplateOrderType>(initial?.orderType ?? "general");
  const [priority, setPriority] = useState<TemplatePriority>(initial?.priority ?? "normal");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [vendorId, setVendorId] = useState(initial?.vendorId ?? "");
  const [recurrence, setRecurrence] = useState<TemplateRecurrence>(initial?.recurrence ?? "monthly");
  const [nextDueDate, setNextDueDate] = useState(initial?.nextDueDate ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!title.trim()) { toast.error("Title is required"); return; }
    setSaving(true);
    try {
      await onSave({
        title, orderType, priority, description,
        location: location || undefined,
        vendorId: (vendorId || undefined) as Id<"vendors"> | undefined,
        recurrence,
        nextDueDate: nextDueDate || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pt-1">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label className="text-xs">Template Title *</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Monthly HVAC Filter Check" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Work Order Type</Label>
          <Select value={orderType} onValueChange={(v) => setOrderType(v as TemplateOrderType)}>
            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(ORDER_TYPE_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Priority</Label>
          <Select value={priority} onValueChange={(v) => setPriority(v as TemplatePriority)}>
            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2">
          <Label className="text-xs">Description</Label>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="text-sm" placeholder="Describe the task…" />
        </div>
        <div>
          <Label className="text-xs">Location / Area</Label>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Common areas, Unit 105…" className="h-8 text-sm" />
        </div>
        <div>
          <Label className="text-xs">Preferred Vendor</Label>
          <Select value={vendorId} onValueChange={setVendorId}>
            <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="None" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {vendors.map((v) => (
                <SelectItem key={v._id} value={v._id}>{v.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Recurrence</Label>
          <Select value={recurrence} onValueChange={(v) => setRecurrence(v as TemplateRecurrence)}>
            <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(RECURRENCE_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Next Due Date</Label>
          <Input type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} className="h-8 text-sm" />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save Template"}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

// ─── Vendor Card ─────────────────────────────────────────────────────────────

function VendorCard({ vendor, locationId }: { vendor: Doc<"vendors">; locationId: Id<"locations"> | undefined }) {
  const updateVendor = useMutation(api.vendors.update);
  const removeVendor = useMutation(api.vendors.remove);
  const spend = useQuery(api.vendors.spendSummary, { vendorId: vendor._id });
  const [editing, setEditing] = useState(false);

  const handleUpdate = async (data: Omit<Doc<"vendors">, "_id" | "_creationTime" | "createdBy" | "isActive">) => {
    await updateVendor({ id: vendor._id, ...data });
    toast.success("Vendor updated");
    setEditing(false);
  };

  const handleDelete = async () => {
    await removeVendor({ id: vendor._id });
    toast.success("Vendor removed");
  };

  const handleToggleActive = async () => {
    await updateVendor({ id: vendor._id, isActive: !vendor.isActive });
  };

  const catColor = CATEGORY_COLORS[vendor.category] ?? "bg-gray-100 text-gray-700";
  const catIcon = CATEGORY_ICONS[vendor.category];

  return (
    <>
      <Card className={cn("transition-opacity", !vendor.isActive && "opacity-60")}>
        <CardContent className="pt-4 pb-4">
          {/* Header row */}
          <div className="flex items-start gap-3">
            <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5", catColor)}>
              {catIcon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm">{vendor.name}</span>
                {vendor.isPreferred && (
                  <Badge variant="outline" className="text-xs gap-0.5 bg-amber-50 text-amber-700 border-amber-200">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-700" />Preferred
                  </Badge>
                )}
                {!vendor.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
              </div>
              <div className="flex items-center gap-3 mt-0.5 flex-wrap text-xs text-muted-foreground">
                <span className={cn("px-1.5 py-0.5 rounded font-medium", catColor)}>{CATEGORY_LABELS[vendor.category]}</span>
                {vendor.contactName && <span className="flex items-center gap-1"><Building2 className="w-3 h-3" />{vendor.contactName}</span>}
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="w-7 h-7 shrink-0 cursor-pointer"><MoreHorizontal className="w-4 h-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setEditing(true)} className="cursor-pointer"><Pencil className="w-3.5 h-3.5 mr-2" />Edit</DropdownMenuItem>
                <DropdownMenuItem onClick={handleToggleActive} className="cursor-pointer">
                  <CheckCircle2 className="w-3.5 h-3.5 mr-2" />{vendor.isActive ? "Mark Inactive" : "Mark Active"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDelete} className="text-destructive cursor-pointer"><Trash2 className="w-3.5 h-3.5 mr-2" />Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Contact info */}
          <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
            {vendor.phone && (
              <a href={`tel:${vendor.phone}`} className="flex items-center gap-1 hover:text-foreground transition-colors">
                <Phone className="w-3 h-3" />{vendor.phone}
              </a>
            )}
            {vendor.email && (
              <a href={`mailto:${vendor.email}`} className="flex items-center gap-1 hover:text-foreground transition-colors">
                <Mail className="w-3 h-3" />{vendor.email}
              </a>
            )}
            {vendor.website && (
              <a href={vendor.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-foreground transition-colors">
                <Globe className="w-3 h-3" />Website
              </a>
            )}
            {vendor.address && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{vendor.address}</span>}
          </div>

          {/* Spend summary */}
          {spend && spend.totalOrders > 0 && (
            <div className="mt-3 pt-3 border-t grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-xs text-muted-foreground">Work Orders</p>
                <p className="font-bold text-sm">{spend.totalOrders}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Completed</p>
                <p className="font-bold text-sm text-green-700">{spend.completedOrders}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Spend</p>
                <p className="font-bold text-sm">${spend.totalSpend.toLocaleString()}</p>
              </div>
            </div>
          )}

          {vendor.notes && (
            <p className="mt-2 text-xs text-muted-foreground line-clamp-2 italic">{vendor.notes}</p>
          )}

          <VendorReviews vendor={vendor} locationId={locationId} />
        </CardContent>
      </Card>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Vendor</DialogTitle></DialogHeader>
          <VendorForm initial={vendor} onSave={handleUpdate} onCancel={() => setEditing(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Template Card ────────────────────────────────────────────────────────────

function TemplateCard({ template, vendors }: { template: TemplateDoc; vendors: Doc<"vendors">[] }) {
  const updateTemplate = useMutation(api.workOrderTemplates.update);
  const removeTemplate = useMutation(api.workOrderTemplates.remove);
  const triggerNow = useMutation(api.workOrderTemplates.triggerNow);
  const [editing, setEditing] = useState(false);
  const [triggering, setTriggering] = useState(false);

  const handleUpdate = async (data: Partial<TemplateDoc>) => {
    await updateTemplate({ id: template._id, ...data });
    toast.success("Template updated");
    setEditing(false);
  };

  const handleTrigger = async () => {
    setTriggering(true);
    try {
      await triggerNow({ id: template._id });
      toast.success("Work order created from template");
    } catch {
      toast.error("Failed to create work order");
    } finally {
      setTriggering(false);
    }
  };

  const isOverdue = template.nextDueDate && template.nextDueDate < new Date().toISOString().slice(0, 10);

  return (
    <>
      <Card className={cn(!template.isActive && "opacity-60")}>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
              <RefreshCcw className="w-4.5 h-4.5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm">{template.title}</span>
                {!template.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
              </div>
              <div className="flex items-center gap-3 mt-0.5 flex-wrap text-xs text-muted-foreground">
                <span>{ORDER_TYPE_LABELS[template.orderType]}</span>
                <span>·</span>
                <span className={cn("flex items-center gap-0.5", template.priority === "urgent" && "text-red-700 font-medium")}>
                  {template.priority === "urgent" ? "⚡" : ""}{template.priority}
                </span>
                <span>·</span>
                <span className="flex items-center gap-1"><RefreshCcw className="w-3 h-3" />{RECURRENCE_LABELS[template.recurrence]}</span>
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="w-7 h-7 shrink-0 cursor-pointer"><MoreHorizontal className="w-4 h-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setEditing(true)} className="cursor-pointer"><Pencil className="w-3.5 h-3.5 mr-2" />Edit</DropdownMenuItem>
                <DropdownMenuItem onClick={() => updateTemplate({ id: template._id, isActive: !template.isActive })} className="cursor-pointer">
                  <CheckCircle2 className="w-3.5 h-3.5 mr-2" />{template.isActive ? "Deactivate" : "Activate"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => removeTemplate({ id: template._id })} className="text-destructive cursor-pointer"><Trash2 className="w-3.5 h-3.5 mr-2" />Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
            {template.vendorName && <span className="flex items-center gap-1"><Building2 className="w-3 h-3" />{template.vendorName}</span>}
            {template.location && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{template.location}</span>}
            {template.nextDueDate && (
              <span className={cn("flex items-center gap-1", isOverdue && "text-red-700 font-medium")}>
                <Clock className="w-3 h-3" />
                Next: {format(parseISO(template.nextDueDate), "MMM d, yyyy")}
                {isOverdue && " (overdue)"}
              </span>
            )}
            {template.lastTriggeredAt && (
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-green-700" />
                Last: {format(parseISO(template.lastTriggeredAt), "MMM d, yyyy")}
              </span>
            )}
          </div>

          {template.description && <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{template.description}</p>}

          <div className="mt-3">
            <Button size="sm" variant="secondary" className="gap-1.5 text-xs" onClick={handleTrigger} disabled={triggering}>
              <Plus className="w-3.5 h-3.5" />{triggering ? "Creating…" : "Create Work Order Now"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Template</DialogTitle></DialogHeader>
          <TemplateForm initial={template} vendors={vendors} onSave={handleUpdate} onCancel={() => setEditing(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function VendorsPage() {
  const { homeId } = useHomeCommunity();
  const vendors = useQuery(api.vendors.list, {});
  const templates = useQuery(api.workOrderTemplates.list, {});
  const createVendor = useMutation(api.vendors.create);
  const createTemplate = useMutation(api.workOrderTemplates.create);

  const [tab, setTab] = useState<"vendors" | "templates">("vendors");
  const [catFilter, setCatFilter] = useState("all");
  const [showInactive, setShowInactive] = useState(false);
  const [showVendorDialog, setShowVendorDialog] = useState(false);
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);

  const loading = vendors === undefined || templates === undefined;

  const activeVendors = (vendors ?? []).filter((v) => showInactive || v.isActive);
  const filteredVendors = catFilter === "all" ? activeVendors : activeVendors.filter((v) => v.category === catFilter);
  const totalSpend = (vendors ?? []).reduce((s, _) => s, 0); // computed server-side per vendor
  const preferredCount = (vendors ?? []).filter((v) => v.isPreferred).length;

  const handleCreateVendor = async (data: Omit<Doc<"vendors">, "_id" | "_creationTime" | "createdBy" | "isActive">) => {
    await createVendor(data);
    toast.success("Vendor added");
    setShowVendorDialog(false);
  };

  const handleCreateTemplate = async (data: Partial<TemplateDoc>) => {
    if (!data.title || !data.orderType || !data.priority || data.description === undefined || !data.recurrence)
      throw new Error("Missing fields");
    await createTemplate({
      title: data.title,
      orderType: data.orderType,
      priority: data.priority,
      description: data.description,
      location: data.location,
      vendorId: data.vendorId,
      recurrence: data.recurrence,
      nextDueDate: data.nextDueDate,
    });
    toast.success("Template created");
    setShowTemplateDialog(false);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Vendors & Maintenance</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage your vendor directory and recurring maintenance templates.</p>
        </div>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => tab === "vendors" ? setShowVendorDialog(true) : setShowTemplateDialog(true)}
        >
          <Plus className="w-4 h-4" />
          {tab === "vendors" ? "Add Vendor" : "New Template"}
        </Button>
      </div>

      {/* KPI cards */}
      {loading ? (
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          <Card><CardContent className="pt-4 pb-4 text-center">
            <div className="flex items-center justify-center gap-1.5 mb-1"><Building2 className="w-4 h-4 text-primary" /><p className="text-xs text-muted-foreground font-medium">Active Vendors</p></div>
            <p className="text-3xl font-bold">{(vendors ?? []).filter((v) => v.isActive).length}</p>
            <p className="text-xs text-muted-foreground">{preferredCount} preferred</p>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4 text-center">
            <div className="flex items-center justify-center gap-1.5 mb-1"><RefreshCcw className="w-4 h-4 text-indigo-600" /><p className="text-xs text-muted-foreground font-medium">Active Templates</p></div>
            <p className="text-3xl font-bold">{(templates ?? []).filter((t) => t.isActive).length}</p>
            <p className="text-xs text-muted-foreground">{(templates ?? []).filter((t) => t.isActive && t.nextDueDate && t.nextDueDate < new Date().toISOString().slice(0, 10)).length} overdue</p>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4 text-center">
            <div className="flex items-center justify-center gap-1.5 mb-1"><TrendingUp className="w-4 h-4 text-green-700" /><p className="text-xs text-muted-foreground font-medium">Total Vendors</p></div>
            <p className="text-3xl font-bold">{(vendors ?? []).length}</p>
            <p className="text-xs text-muted-foreground">across all categories</p>
          </CardContent></Card>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as "vendors" | "templates")}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <TabsList>
            <TabsTrigger value="vendors">Vendor Directory</TabsTrigger>
            <TabsTrigger value="templates">Recurring Templates</TabsTrigger>
          </TabsList>

          {tab === "vendors" && (
            <div className="flex items-center gap-2">
              <Select value={catFilter} onValueChange={setCatFilter}>
                <SelectTrigger className="h-8 text-xs w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Switch checked={showInactive} onCheckedChange={setShowInactive} className="scale-75" />
                <span>Show inactive</span>
              </div>
            </div>
          )}
        </div>

        <TabsContent value="vendors" className="mt-4">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)}
            </div>
          ) : filteredVendors.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Building2 /></EmptyMedia>
                <EmptyTitle>No vendors found</EmptyTitle>
                <EmptyDescription>Add your first vendor to start tracking contacts and spend.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" onClick={() => setShowVendorDialog(true)}><Plus className="w-4 h-4 mr-1" />Add Vendor</Button></EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredVendors.map((v) => (
                <motion.div key={v._id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  <VendorCard vendor={v} locationId={homeId} />
                </motion.div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="templates" className="mt-4">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
            </div>
          ) : (templates ?? []).length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><RefreshCcw /></EmptyMedia>
                <EmptyTitle>No recurring templates</EmptyTitle>
                <EmptyDescription>Create templates for tasks like monthly HVAC checks or weekly common-area cleaning.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" onClick={() => setShowTemplateDialog(true)}><Plus className="w-4 h-4 mr-1" />New Template</Button></EmptyContent>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(templates ?? []).map((t) => (
                <motion.div key={t._id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  <TemplateCard template={t} vendors={(vendors ?? []).filter((v) => v.isActive)} />
                </motion.div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Add Vendor Dialog */}
      <Dialog open={showVendorDialog} onOpenChange={setShowVendorDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add Vendor</DialogTitle></DialogHeader>
          <VendorForm onSave={handleCreateVendor} onCancel={() => setShowVendorDialog(false)} />
        </DialogContent>
      </Dialog>

      {/* Add Template Dialog */}
      <Dialog open={showTemplateDialog} onOpenChange={setShowTemplateDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>New Recurring Template</DialogTitle></DialogHeader>
          <TemplateForm vendors={(vendors ?? []).filter((v) => v.isActive)} onSave={handleCreateTemplate} onCancel={() => setShowTemplateDialog(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
