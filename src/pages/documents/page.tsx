import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { requiredDocsFor } from "@/lib/document-types.ts";
import { CheckCircle2, AlertCircle, Search, FileText } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { useState, useMemo } from "react";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import FormsLibrary from "./_components/forms-library.tsx";

type DocRecord = Doc<"documents">;

const isDone = (docs: DocRecord[], key: string) => {
  const rec = docs.find((r) => r.docType === key);
  return rec?.status === "signed" || rec?.status === "received";
};

function getMissingRequired(docs: DocRecord[], careLevel?: string): string[] {
  return requiredDocsFor(careLevel).filter((d) => !isDone(docs, d.key)).map((d) => d.label);
}

function getCompletionPct(docs: DocRecord[], careLevel?: string): number {
  const required = requiredDocsFor(careLevel);
  const completed = required.filter((d) => isDone(docs, d.key)).length;
  return required.length > 0 ? Math.round((completed / required.length) * 100) : 0;
}

function statusBadge(pct: number, missing: number) {
  if (pct === 100)
    return (
      <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400 font-medium">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Complete
      </span>
    );
  if (missing > 0)
    return (
      <span className="flex items-center gap-1 text-xs text-destructive font-medium">
        <AlertCircle className="w-3.5 h-3.5" />
        {missing} missing
      </span>
    );
  return (
    <span className="text-xs text-muted-foreground font-medium">{pct}%</span>
  );
}

function DocOverviewInner() {
  const data = useQuery(api.documents.overviewAllLeads, {});
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "complete" | "incomplete" | "missing">("all");

  const rows = useMemo(() => {
    if (!data) return [];
    return data
      .map(({ lead, docs }) => ({
        lead,
        docs,
        pct: getCompletionPct(docs, lead.careLevel),
        missing: getMissingRequired(docs, lead.careLevel),
      }))
      .filter(({ lead }) => {
        const name = `${lead.firstName} ${lead.lastName}`.toLowerCase();
        return name.includes(search.toLowerCase());
      })
      .filter(({ pct, missing }) => {
        if (filterStatus === "complete") return pct === 100;
        if (filterStatus === "incomplete") return pct < 100;
        if (filterStatus === "missing") return missing.length > 0;
        return true;
      })
      .sort((a, b) => a.pct - b.pct); // least complete first
  }, [data, search, filterStatus]);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search residents..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as typeof filterStatus)}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All residents</SelectItem>
            <SelectItem value="missing">Missing required docs</SelectItem>
            <SelectItem value="incomplete">Incomplete</SelectItem>
            <SelectItem value="complete">Complete</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Summary banner */}
      {data.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Total Residents", value: data.length, color: "text-foreground" },
            {
              label: "Docs Complete",
              value: data.filter(({ lead, docs }) => getCompletionPct(docs, lead.careLevel) === 100).length,
              color: "text-green-700 dark:text-green-400",
            },
            {
              label: "Missing Required",
              value: data.filter(({ lead, docs }) => getMissingRequired(docs, lead.careLevel).length > 0).length,
              color: "text-destructive",
            },
          ].map((s) => (
            <div key={s.label} className="bg-card border rounded-xl p-4 text-center">
              <p className={cn("text-2xl font-bold", s.color)}>{s.value}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Table */}
      {rows.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">
          No residents match your filter.
        </div>
      ) : (
        <div className="bg-card border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/30">
                <th className="text-left px-2 sm:px-4 py-3 font-medium text-muted-foreground">Resident</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Stage</th>
                <th className="text-left px-2 sm:px-4 py-3 font-medium text-muted-foreground">Progress</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell">Missing Required</th>
                <th className="text-left px-2 sm:px-4 py-3 font-medium text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(({ lead, pct, missing }) => (
                <tr
                  key={lead._id}
                  className="hover:bg-accent/30 cursor-pointer transition-colors"
                  onClick={() => navigate(`/leads/${lead._id}`)}
                >
                  <td className="px-2 sm:px-4 py-3 font-medium">
                    <div className="max-w-[90px] sm:max-w-none truncate">
                      {lead.firstName} {lead.lastName}
                    </div>
                    {lead.unitNumber && (
                      <span className="text-xs text-muted-foreground">#{lead.unitNumber}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden sm:table-cell">
                    <Badge variant="outline" className="text-xs capitalize">
                      {lead.stage.replace(/_/g, " ")}
                    </Badge>
                  </td>
                  <td className="px-2 sm:px-4 py-3">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-[64px] sm:min-w-[100px]">
                      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            pct === 100 ? "bg-green-500" : missing.length > 0 ? "bg-destructive" : "bg-primary",
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs text-muted-foreground w-8 shrink-0">{pct}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {missing.length > 0 ? (
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {missing.slice(0, 3).map((m) => (
                          <span
                            key={m}
                            className="text-[10px] bg-destructive/10 text-destructive px-1.5 py-0.5 rounded"
                          >
                            {m}
                          </span>
                        ))}
                        {missing.length > 3 && (
                          <span className="text-[10px] text-muted-foreground">+{missing.length - 3} more</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 sm:px-4 py-3">
                    {statusBadge(pct, missing.length)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function DocumentsOverviewPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "forms" ? "forms" : "progress";
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <FileText className="w-6 h-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Documents</h1>
          <p className="text-muted-foreground text-sm">Track resident paperwork and find blank forms to print</p>
        </div>
      </div>
      <Tabs value={tab} onValueChange={(v) => setParams(v === "forms" ? { tab: "forms" } : {}, { replace: true })}>
        <TabsList>
          <TabsTrigger value="progress" className="cursor-pointer">Resident Progress</TabsTrigger>
          <TabsTrigger value="forms" className="cursor-pointer">Forms Library</TabsTrigger>
        </TabsList>
        <TabsContent value="progress" className="pt-4">
          <Authenticated>
            <DocOverviewInner />
          </Authenticated>
        </TabsContent>
        <TabsContent value="forms" className="pt-4">
          <FormsLibrary />
        </TabsContent>
      </Tabs>
    </div>
  );
}
