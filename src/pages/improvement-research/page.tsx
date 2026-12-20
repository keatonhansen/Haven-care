import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { CalendarClock, Lightbulb, Play } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { cappedNote, friendlyResearchError } from "@/convex/improvementResearchLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Report = Doc<"improvement_research">;

const STATUS_LABEL: Record<Report["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Researching" },
  completed: { tone: "success", label: "Done" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

/** The message to show for a refused start: the agent's code, mapped to a friendly sentence. */
function startErrorMessage(error: unknown): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data = error.data as { code?: unknown; message?: unknown };
    if (data.code === "CONFLICT" || data.code === "FORBIDDEN" || data.code === "UNAUTHENTICATED") {
      return typeof data.message === "string" ? data.message : "You can't run the research.";
    }
    return friendlyResearchError(typeof data.code === "string" ? data.code : null);
  }
  return friendlyResearchError(null);
}

function ReportCard({ report }: { report: Report }) {
  const s = STATUS_LABEL[report.status];
  const started = new Date(report.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d, yyyy")}
          <span className="block text-xs font-normal text-muted-foreground">
            {report.trigger === "scheduled" ? "Weekly run" : `Run by ${report.requestedByName ?? "a leader"}`} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {report.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The agent is researching. This can take several minutes; the report appears here when it's ready.
          </p>
        )}
        {report.status === "failed" && <p className="text-sm">{friendlyResearchError(report.errorCode)}</p>}
        {report.status === "capped" && <p className="text-xs text-muted-foreground">{cappedNote(report.cappedReason)}</p>}
        {report.status === "cancelled" && <p className="text-xs text-muted-foreground">This run was stopped before it finished.</p>}
        {report.report && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown
              components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}
            >
              {report.report}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ResearchInner() {
  const status = useQuery(api.improvementResearch.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.improvementResearch.list, {}, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.improvementResearch.runNow);
  const setWeekly = useMutation(api.improvementResearch.setWeekly);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({});
      toast.success("Research started. The report will appear here when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleWeekly = async (enabled: boolean) => {
    try {
      await setWeekly({ enabled });
      toast.success(enabled ? "Weekly research turned on." : "Weekly research paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Lightbulb className="size-5 text-primary" /> Improvement Research
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            An AI research agent studies leading senior living, eMAR and CRM products and suggests ways to improve this platform.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Run research now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Weekly research (Mondays)</p>
            <p className="text-xs text-muted-foreground">
              {status?.weeklyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each run uses AI credits.`
                : "Off. Turn it on to get a fresh report every Monday. Each run uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch
              checked={status.weeklyEnabled}
              onCheckedChange={handleWeekly}
              aria-label="Weekly research"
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
            <EmptyMedia variant="icon"><Lightbulb /></EmptyMedia>
            <EmptyTitle>No research yet</EmptyTitle>
            <EmptyDescription>Run the research now, or turn on the weekly run to get a report every Monday.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((r) => <ReportCard key={r._id} report={r} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older reports</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function ImprovementResearchPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Lightbulb /></EmptyMedia>
              <EmptyTitle>Sign in to see improvement research</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <ResearchInner />
      </Authenticated>
    </>
  );
}
