import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { CalendarClock, Play, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { friendlyResidentCheckError, residentCheckCappedNote } from "@/convex/residentChecksLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Check = Doc<"resident_checks">;

const STATUS_LABEL: Record<Check["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Checking" },
  completed: { tone: "success", label: "Done" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

/** The message to show for a refused start: our own codes keep their message, agent codes get a friendly sentence. */
function startErrorMessage(error: unknown): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data: { code?: unknown; message?: unknown } = error.data;
    const ownCodes = ["CONFLICT", "FORBIDDEN", "UNAUTHENTICATED", "BAD_REQUEST"];
    if (typeof data.code === "string" && ownCodes.includes(data.code)) {
      return typeof data.message === "string" ? data.message : "You can't run the resident check.";
    }
    return friendlyResidentCheckError(typeof data.code === "string" ? data.code : null);
  }
  return friendlyResidentCheckError(null);
}

function CheckCard({ check }: { check: Check }) {
  const s = STATUS_LABEL[check.status];
  const started = new Date(check.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d, yyyy")}
          <span className="block text-xs font-normal text-muted-foreground">
            {check.trigger === "scheduled" ? "Daily check" : `Run by ${check.requestedByName ?? "a leader"}`} ·{" "}
            {check.residentCount} residents · {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {check.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The Resident Checker is reviewing records. This can take a few minutes; the report appears here when it's ready.
          </p>
        )}
        {check.status === "failed" && <p className="text-sm">{friendlyResidentCheckError(check.errorCode)}</p>}
        {check.status === "capped" && (
          <p className="text-xs text-muted-foreground">{residentCheckCappedNote(check.cappedReason)}</p>
        )}
        {check.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This check was stopped before it finished.</p>
        )}
        {check.report && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {check.report}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ResidentChecksInner() {
  const status = useQuery(api.residentChecks.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.residentChecks.list, {}, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.residentChecks.runNow);
  const setDaily = useMutation(api.residentChecks.setDaily);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({});
      toast.success("Resident check started. The report will appear here when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleDaily = async (enabled: boolean) => {
    try {
      await setDaily({ enabled });
      toast.success(enabled ? "Daily resident check turned on." : "Daily resident check paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <UserCheck className="size-5 text-primary" /> Resident Checks
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            The Resident Checker reviews current and upcoming residents for missing details, bad dates or contacts,
            duplicates, unit conflicts, and upcoming move-ins and move-outs.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Check residents now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Daily check (every morning)</p>
            <p className="text-xs text-muted-foreground">
              {status?.dailyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each run uses AI credits.`
                : "Off. Turn it on to get a fresh report every morning. Each run uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch
              checked={status.dailyEnabled}
              onCheckedChange={handleDaily}
              aria-label="Daily resident check"
              className="cursor-pointer"
            />
          ) : <Skeleton className="h-5 w-9" />}
        </CardContent>
      </Card>

      {pageStatus === "LoadingFirstPage" ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}
        </div>
      ) : results.length === 0 && pageStatus === "Exhausted" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><UserCheck /></EmptyMedia>
            <EmptyTitle>No resident checks yet</EmptyTitle>
            <EmptyDescription>Check residents now, or turn on the daily check to get a report every morning.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((c) => <CheckCard key={c._id} check={c} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older checks</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function ResidentChecksPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><UserCheck /></EmptyMedia>
              <EmptyTitle>Sign in to see resident checks</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <ResidentChecksInner />
      </Authenticated>
    </>
  );
}
