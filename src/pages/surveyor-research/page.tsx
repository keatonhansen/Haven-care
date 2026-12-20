import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { CalendarClock, Play, Landmark } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { friendlySurveyorError, surveyorCappedNote } from "@/convex/surveyorResearchLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Report = Doc<"surveyor_research">;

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
    const data: { code?: unknown; message?: unknown } = error.data;
    if (data.code === "CONFLICT" || data.code === "FORBIDDEN" || data.code === "UNAUTHENTICATED") {
      return typeof data.message === "string" ? data.message : "You can't run surveyor research.";
    }
    return friendlySurveyorError(typeof data.code === "string" ? data.code : null);
  }
  return friendlySurveyorError(null);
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
            {report.trigger === "scheduled" ? "Weekly research" : `Run by ${report.requestedByName ?? "a leader"}`} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {report.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The assistant is researching what surveyors look for. This can take several minutes; the report appears here when it's ready.
          </p>
        )}
        {report.status === "failed" && <p className="text-sm">{friendlySurveyorError(report.errorCode)}</p>}
        {report.status === "capped" && (
          <p className="text-xs text-muted-foreground">{surveyorCappedNote(report.cappedReason)}</p>
        )}
        {report.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This research was stopped before it finished.</p>
        )}
        {report.report && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {report.report}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SurveyorResearchInner() {
  const status = useQuery(api.surveyorResearch.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.surveyorResearch.list, {}, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.surveyorResearch.runNow);
  const setWeekly = useMutation(api.surveyorResearch.setWeekly);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({});
      toast.success("Surveyor research started. The report will appear here when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleWeekly = async (enabled: boolean) => {
    try {
      await setWeekly({ enabled });
      toast.success(enabled ? "Weekly surveyor research turned on." : "Weekly surveyor research paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Landmark className="size-5 text-primary" /> Surveyor Research
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            The State Officer and Surveyor Research Assistant looks into what state licensing surveyors focus on and gives leaders a readiness checklist.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Research now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Weekly research (Thursdays)</p>
            <p className="text-xs text-muted-foreground">
              {status?.weeklyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each run uses AI credits.`
                : "Off. Turn it on to get a fresh survey readiness report every Thursday. Each run uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch
              checked={status.weeklyEnabled}
              onCheckedChange={handleWeekly}
              aria-label="Weekly surveyor research"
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
            <EmptyMedia variant="icon"><Landmark /></EmptyMedia>
            <EmptyTitle>No reports yet</EmptyTitle>
            <EmptyDescription>Research now, or turn on weekly research to get a survey readiness report every Thursday.</EmptyDescription>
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

export default function SurveyorResearchPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Landmark /></EmptyMedia>
              <EmptyTitle>Sign in to see surveyor research</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <SurveyorResearchInner />
      </Authenticated>
    </>
  );
}
