import { useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { AUDIT_ACTIONS, dayRangeMs } from "@/convex/securityLogic.ts";
import { format } from "date-fns";
import { motion } from "motion/react";
import {
  Shield, Search, User, FileText, Receipt, AlertTriangle,
  Wrench, Settings, ChevronDown, BarChart2, RefreshCw, Pill, Eye, Siren,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import AuditFilters from "./_components/audit-filters.tsx";
import { EMPTY_FILTERS, hasFilters, type AuditFilterState } from "./_lib/filters.ts";

const RESOURCE_ICONS: Record<string, React.ElementType> = {
  lead: User,
  medication: Pill,
  document: FileText,
  sign_request: FileText,
  billing: Receipt,
  incident: AlertTriangle,
  work_order: Wrench,
  settings: Settings,
  user: User,
};

const ACTION_COLORS: Record<string, string> = {
  "lead.create": "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  "lead.update": "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  "lead.stage_change": "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
  "document.status_changed": "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  "sign_request.sent": "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400",
  "sign_request.signed": "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  "manual_entry": "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

function getActionColor(action: string) {
  return ACTION_COLORS[action] ?? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
}

type LogEntry = {
  _id: Id<"audit_logs">;
  _creationTime: number;
  action: string;
  resourceType: string;
  resourceId?: string;
  resourceLabel?: string;
  description: string;
  userName?: string;
  userEmail?: string;
  before?: string;
  after?: string;
  leadId?: Id<"leads">;
};

function LogRow({ log }: { log: LogEntry }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = RESOURCE_ICONS[log.resourceType] ?? Shield;
  const hasDiff = log.before || log.after;
  const emergency = log.action === AUDIT_ACTIONS.BREAK_GLASS;
  const phiView = log.action === AUDIT_ACTIONS.PHI_VIEW;

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("border rounded-lg bg-card overflow-hidden", emergency && "border-red-300 bg-red-50/60")}
    >
      <div
        className={cn("flex items-start gap-3 p-4", hasDiff && "cursor-pointer hover:bg-muted/30")}
        onClick={() => hasDiff && setExpanded((e) => !e)}
      >
        <div className="rounded-full bg-muted p-1.5 shrink-0 mt-0.5">
          <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-0.5">
            {emergency ? (
              <StatusBadge tone="critical" icon={Siren}>Emergency access</StatusBadge>
            ) : phiView ? (
              <StatusBadge tone="info" icon={Eye}>Sensitive field viewed</StatusBadge>
            ) : (
              <span className={cn("text-xs font-mono px-1.5 py-0.5 rounded", getActionColor(log.action))}>
                {log.action}
              </span>
            )}
            {log.resourceLabel && (
              <span className="text-xs font-medium truncate">{log.resourceLabel}</span>
            )}
          </div>
          <p className="text-sm text-foreground">{log.description}</p>
          <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
            <span>{format(new Date(log._creationTime), "MMM d, yyyy · h:mm a")}</span>
            {log.userName && <span className="flex items-center gap-1"><User className="w-3 h-3" />{log.userName}</span>}
          </div>
        </div>
        {hasDiff && (
          <ChevronDown className={cn("w-4 h-4 text-muted-foreground shrink-0 transition-transform mt-1", expanded && "rotate-180")} />
        )}
      </div>

      {expanded && hasDiff && (
        <div className="border-t bg-muted/20 px-4 py-3 grid grid-cols-2 gap-4 text-xs font-mono">
          {log.before && (
            <div>
              <p className="text-muted-foreground mb-1 font-sans font-medium">Before</p>
              <pre className="bg-destructive/5 text-destructive rounded p-2 overflow-auto max-h-40 whitespace-pre-wrap break-all">
                {JSON.stringify(JSON.parse(log.before), null, 2)}
              </pre>
            </div>
          )}
          {log.after && (
            <div>
              <p className="text-muted-foreground mb-1 font-sans font-medium">After</p>
              <pre className="bg-green-500/5 text-green-800 dark:text-green-400 rounded p-2 overflow-auto max-h-40 whitespace-pre-wrap break-all">
                {JSON.stringify(JSON.parse(log.after), null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}

function StatsPanel() {
  const stats = useQuery(api.auditLog.stats, {});
  if (!stats) return <Skeleton className="h-28 w-full" />;

  const typeEntries = Object.entries(stats.byType).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm">Activity by Type <span className="font-normal text-muted-foreground">(last 500)</span></CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <div className="space-y-1.5">
            {typeEntries.map(([type, count]) => (
              <div key={type} className="flex items-center gap-2 text-sm">
                <span className="capitalize w-28 truncate text-muted-foreground">{type}</span>
                <div className="flex-1 bg-muted rounded-full h-1.5">
                  <div
                    className="bg-primary rounded-full h-1.5"
                    style={{ width: `${Math.min((count / stats.totalRecent) * 100 * 3, 100)}%` }}
                  />
                </div>
                <span className="text-xs font-medium w-8 text-right">{count}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5" /> Top Users
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <div className="space-y-2">
            {stats.topUsers.length === 0 && <p className="text-sm text-muted-foreground">No data yet</p>}
            {stats.topUsers.map((u, i) => (
              <div key={u.userId} className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground text-xs w-4">{i + 1}.</span>
                <span className="flex-1 truncate">{u.name}</span>
                <Badge variant="secondary" className="text-xs">{u.count}</Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function AuditLogInner() {
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounce(search, 400);
  const [filters, setFilters] = useState<AuditFilterState>(EMPTY_FILTERS);
  const [tz] = useState(() => new Date().getTimezoneOffset());
  const range = dayRangeMs(filters.from || undefined, filters.to || undefined, tz);
  const serverArgs = {
    resourceType: filters.resourceType !== "all" ? filters.resourceType : undefined,
    action: filters.action !== "all" ? filters.action : undefined,
    userId: (filters.userId ?? undefined) as Id<"users"> | undefined,
    leadId: (filters.leadId ?? undefined) as Id<"leads"> | undefined,
    fromMs: range.startMs,
    toMs: range.endMs,
  };

  const { results, status, loadMore, isLoading } = usePaginatedQuery(
    api.auditLog.list,
    { ...serverArgs, search: debouncedSearch || undefined },
    { initialNumItems: 25 }
  );
  const filtered = hasFilters(filters) || !!search;
  const clearAll = () => { setSearch(""); setFilters(EMPTY_FILTERS); };

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <div className="rounded-lg bg-primary/10 p-2">
          <Shield className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="font-serif text-2xl font-semibold">Audit Log</h1>
          <p className="text-sm text-muted-foreground">Who changed or viewed what, and when</p>
        </div>
      </div>

      <StatsPanel />

      {/* Filters */}
      <Card className="mb-4 py-4">
        <CardContent className="space-y-3 px-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search descriptions on the loaded entries…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <AuditFilters value={filters} onChange={setFilters} serverArgs={serverArgs} />
        </CardContent>
      </Card>

      {/* Log entries */}
      {status === "LoadingFirstPage" ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : results.length === 0 && status === "Exhausted" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Shield /></EmptyMedia>
            <EmptyTitle>No audit log entries</EmptyTitle>
            <EmptyDescription>{filtered ? "Nothing matches these filters." : "Changes and record views will appear here."}</EmptyDescription>
          </EmptyHeader>
          {filtered && (
            <EmptyContent>
              <Button variant="ghost" size="sm" onClick={clearAll} className="cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> Clear filters
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="space-y-2">
          {(results as LogEntry[]).map((log) => <LogRow key={log._id} log={log} />)}
          {status !== "Exhausted" && (
            <div className="pt-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => loadMore(25)} disabled={isLoading || status !== "CanLoadMore"} className="cursor-pointer">
                {status === "LoadingMore" && <Spinner />}Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AccessDenied() {
  return (
    <div className="p-6 text-center py-16">
      <Shield className="w-10 h-10 mx-auto mb-3 text-muted-foreground opacity-40" />
      <h2 className="font-semibold mb-1">Admin Access Required</h2>
      <p className="text-sm text-muted-foreground">The Audit Log is restricted to admin users only.</p>
    </div>
  );
}

function AuditLogGate() {
  const currentUser = useQuery(api.users.getCurrentUser);
  if (currentUser === undefined) return <Skeleton className="h-48 m-6" />;
  if (currentUser?.role !== "admin" && currentUser?.role !== "corporate") return <AccessDenied />;
  return <AuditLogInner />;
}

export default function AuditLogPage() {
  return (
    <>
      <AuthLoading><Skeleton className="h-48 m-6" /></AuthLoading>
      <Unauthenticated><AccessDenied /></Unauthenticated>
      <Authenticated><AuditLogGate /></Authenticated>
    </>
  );
}
