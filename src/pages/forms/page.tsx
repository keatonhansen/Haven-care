import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import {
  Plus,
  Search,
  ClipboardList,
  Pencil,
  Trash2,
  Eye,
  PlayCircle,
  MoreHorizontal,
  FileText,
  Users,
} from "lucide-react";
import { format } from "date-fns";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";
import { useAuth } from "@/hooks/use-auth.ts";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import FormBuilderDialog from "./_components/form-builder-dialog.tsx";
import FormFillDialog from "./_components/form-fill-dialog.tsx";
import SubmissionViewerDialog from "./_components/submission-viewer-dialog.tsx";
import { parseFields, CATEGORY_LABELS, CATEGORY_COLORS } from "./_lib/form-types.ts";

const CATEGORY_OPTIONS = [
  { value: "all", label: "All Categories" },
  { value: "intake", label: "Intake" },
  { value: "assessment", label: "Assessment" },
  { value: "satisfaction", label: "Satisfaction Survey" },
  { value: "incident", label: "Incident" },
  { value: "other", label: "Other" },
];

function FormsPageInner() {
  const { user } = useAuth();
  const currentUser = useQuery(api.users.getCurrentUser);
  const isAdmin = currentUser?.role === "admin";

  const [tab, setTab] = useState("forms");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Form dialogs
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingForm, setEditingForm] = useState<Doc<"custom_forms"> | null>(null);
  const [fillingForm, setFillingForm] = useState<Doc<"custom_forms"> | null>(null);
  const [viewingSubmission, setViewingSubmission] = useState<Id<"form_submissions"> | null>(null);

  const forms = useQuery(api.customForms.list, { includeInactive: isAdmin });
  const submissions = useQuery(api.customForms.listSubmissions, {});
  const stats = useQuery(api.customForms.getStats);
  const archiveForm = useMutation(api.customForms.remove);

  const filteredForms = (forms ?? []).filter((f) => {
    if (search && !f.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (categoryFilter !== "all" && f.category !== categoryFilter) return false;
    return true;
  });

  const filteredSubmissions = (submissions ?? []).filter((s) => {
    if (search && !s.formTitle.toLowerCase().includes(search.toLowerCase()) &&
      !(s.leadName ?? "").toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const handleArchive = async (form: Doc<"custom_forms">) => {
    try {
      await archiveForm({ id: form._id });
      toast.success("Form archived");
    } catch {
      toast.error("Failed to archive form");
    }
  };

  return (
    <div className="flex-1 overflow-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Custom Forms</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Build forms and track submissions</p>
        </div>
        {isAdmin && (
          <Button onClick={() => { setEditingForm(null); setBuilderOpen(true); }} className="gap-2">
            <Plus className="w-4 h-4" />
            New Form
          </Button>
        )}
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                  <ClipboardList className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.totalForms}</p>
                  <p className="text-xs text-muted-foreground">Active Forms</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <FileText className="w-4 h-4 text-green-700" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.totalSubmissions}</p>
                  <p className="text-xs text-muted-foreground">Submissions</p>
                </div>
              </div>
            </CardContent>
          </Card>
          {Object.entries(stats.byCategory).slice(0, 2).map(([cat, count]) => (
            <Card key={cat}>
              <CardContent className="pt-4 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-accent flex items-center justify-center">
                    <Users className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold">{count}</p>
                    <p className="text-xs text-muted-foreground">{CATEGORY_LABELS[cat]} Forms</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search forms or submissions..."
            className="pl-9"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORY_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="forms">
            Forms
            {(forms?.length ?? 0) > 0 && (
              <Badge variant="secondary" className="ml-1.5 text-xs">{forms?.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="submissions">
            Submissions
            {(submissions?.length ?? 0) > 0 && (
              <Badge variant="secondary" className="ml-1.5 text-xs">{submissions?.length}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Forms Tab */}
        <TabsContent value="forms" className="mt-4">
          {forms === undefined && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
            </div>
          )}

          {forms !== undefined && filteredForms.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
                <EmptyTitle>No forms yet</EmptyTitle>
                <EmptyDescription>
                  {isAdmin ? "Create your first form to get started." : "No forms available yet."}
                </EmptyDescription>
              </EmptyHeader>
              {isAdmin && (
                <EmptyContent>
                  <Button size="sm" onClick={() => { setEditingForm(null); setBuilderOpen(true); }}>
                    <Plus className="w-4 h-4 mr-1.5" /> Create Form
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          )}

          <div className="space-y-3">
            {filteredForms.map((form) => (
              <FormCard
                key={form._id}
                form={form}
                isAdmin={isAdmin}
                onFill={() => setFillingForm(form)}
                onEdit={() => { setEditingForm(form); setBuilderOpen(true); }}
                onArchive={() => handleArchive(form)}
              />
            ))}
          </div>
        </TabsContent>

        {/* Submissions Tab */}
        <TabsContent value="submissions" className="mt-4">
          {submissions === undefined && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
            </div>
          )}

          {submissions !== undefined && filteredSubmissions.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><FileText /></EmptyMedia>
                <EmptyTitle>No submissions yet</EmptyTitle>
                <EmptyDescription>Submissions will appear here after staff fill out forms.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          <div className="space-y-2">
            {filteredSubmissions.map((sub) => (
              <div
                key={sub._id}
                className="flex items-center gap-4 p-4 border rounded-lg hover:bg-accent/50 cursor-pointer transition-colors"
                onClick={() => setViewingSubmission(sub._id)}
              >
                <div className="w-9 h-9 rounded-full bg-accent flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{sub.formTitle}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    {sub.leadName && (
                      <span className="text-xs text-muted-foreground">
                        Resident: <span className="text-foreground">{sub.leadName}</span>
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">by {sub.submitterName}</span>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground shrink-0">
                  {format(new Date(sub.submittedAt), "MMM d, yyyy")}
                </div>
                <Eye className="w-4 h-4 text-muted-foreground shrink-0" />
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      {builderOpen && (
        <FormBuilderDialog
          open={builderOpen}
          onClose={() => { setBuilderOpen(false); setEditingForm(null); }}
          existing={editingForm}
        />
      )}
      {fillingForm && (
        <FormFillDialog
          form={fillingForm}
          open={!!fillingForm}
          onClose={() => setFillingForm(null)}
        />
      )}
      <SubmissionViewerDialog
        submissionId={viewingSubmission}
        open={!!viewingSubmission}
        onClose={() => setViewingSubmission(null)}
        isAdmin={isAdmin}
      />
    </div>
  );
}

// ─── Form Card ────────────────────────────────────────────────────────────────

type FormCardProps = {
  form: Doc<"custom_forms">;
  isAdmin: boolean;
  onFill: () => void;
  onEdit: () => void;
  onArchive: () => void;
};

function FormCard({ form, isAdmin, onFill, onEdit, onArchive }: FormCardProps) {
  const fields = parseFields(form.fields);
  return (
    <div className={cn(
      "border rounded-lg p-4 flex items-start gap-4 transition-colors",
      !form.isActive && "opacity-60 bg-muted/30",
    )}>
      <div className="w-10 h-10 rounded-lg bg-accent flex items-center justify-center shrink-0 mt-0.5">
        <ClipboardList className="w-5 h-5 text-muted-foreground" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-medium text-sm">{form.title}</h3>
          <Badge className={cn("text-xs", CATEGORY_COLORS[form.category])}>
            {CATEGORY_LABELS[form.category]}
          </Badge>
          {!form.isActive && <Badge variant="secondary" className="text-xs">Archived</Badge>}
        </div>
        {form.description && (
          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{form.description}</p>
        )}
        <p className="text-xs text-muted-foreground mt-1">
          {fields.length} field{fields.length !== 1 ? "s" : ""}
          {" · "}
          Created {format(new Date(form._creationTime), "MMM d, yyyy")}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {form.isActive && (
          <Button size="sm" variant="secondary" className="gap-1.5 cursor-pointer" onClick={onFill}>
            <PlayCircle className="w-3.5 h-3.5" />
            Fill Out
          </Button>
        )}
        {isAdmin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="w-8 h-8 cursor-pointer">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit} className="cursor-pointer">
                <Pencil className="w-4 h-4 mr-2" /> Edit Form
              </DropdownMenuItem>
              {form.isActive && (
                <DropdownMenuItem
                  onClick={onArchive}
                  className="text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2" /> Archive
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}

export default function FormsPage() {
  return (
    <Authenticated>
      <FormsPageInner />
    </Authenticated>
  );
}
