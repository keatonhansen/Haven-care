import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { CalendarClock, Play, Scale } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { friendlyRegulationError, regulationCappedNote } from "@/convex/regulationWatchLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Briefing = Doc<"regulation_watch">;

const STATUS_LABEL: Record<Briefing["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Checking" },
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
      return typeof data.message === "string" ? data.message : "You can't run the regulation check.";
    }
    return friendlyRegulationError(typeof data.code === "string" ? data.code : null);
  }
  return friendlyRegulationError(null);
}

function BriefingCard({ briefing }: { briefing: Briefing }) {
  const s = STATUS_LABEL[briefing.status];
  const started = new Date(briefing.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d, yyyy")}
          <span className="block text-xs font-normal text-muted-foreground">
            {briefing.trigger === "scheduled" ? "Weekly check" : `Run by ${briefing.requestedByName ?? "a leader"}`} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {briefing.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The agent is reviewing regulations. This can take several minutes; the briefing appears here when it's ready.
          </p>
        )}
        {briefing.status === "failed" && <p className="text-sm">{friendlyRegulationError(briefing.errorCode)}</p>}
        {briefing.status === "capped" && (
          <p className="text-xs text-muted-foreground">{regulationCappedNote(briefing.cappedReason)}</p>
        )}
        {briefing.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This check was stopped before it finished.</p>
        )}
        {briefing.briefing && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {briefing.briefing}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RegulationWatchInner() {
  const status = useQuery(api.regulationWatch.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.regulationWatch.list, {}, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.regulationWatch.runNow);
  const setWeekly = useMutation(api.regulationWatch.setWeekly);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({});
      toast.success("Regulation check started. The briefing will appear here when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleWeekly = async (enabled: boolean) => {
    try {
      await setWeekly({ enabled });
      toast.success(enabled ? "Weekly regulation check turned on." : "Weekly regulation check paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Scale className="size-5 text-primary" /> Regulation Watch
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            The Rules And Regulation Chief reviews licensing, medication and staffing rules and tells leaders what changed and what to do.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Check regulations now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Weekly check (Wednesdays)</p>
            <p className="text-xs text-muted-foreground">
              {status?.weeklyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each run uses AI credits.`
                : "Off. Turn it on to get a fresh briefing every Wednesday. Each run uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch
              checked={status.weeklyEnabled}
              onCheckedChange={handleWeekly}
              aria-label="Weekly regulation check"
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
            <EmptyMedia variant="icon"><Scale /></EmptyMedia>
            <EmptyTitle>No briefings yet</EmptyTitle>
            <EmptyDescription>Check regulations now, or turn on the weekly check to get a briefing every Wednesday.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((b) => <BriefingCard key={b._id} briefing={b} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older briefings</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function RegulationWatchPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Scale /></EmptyMedia>
              <EmptyTitle>Sign in to see regulation briefings</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <RegulationWatchInner />
      </Authenticated>
    </>
  );
}
