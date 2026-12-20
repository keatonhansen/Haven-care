import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { formatDistanceToNow, format } from "date-fns";
import { CalendarClock, Play, Salad } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { dieteticsCappedNote, friendlyDieteticsError } from "@/convex/dieteticsAdvisorLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Review = Doc<"dietetics_reviews">;

const STATUS_LABEL: Record<Review["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Reviewing" },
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
      return typeof data.message === "string" ? data.message : "You can't run the dietary review.";
    }
    return friendlyDieteticsError(typeof data.code === "string" ? data.code : null);
  }
  return friendlyDieteticsError(null);
}

function ReviewCard({ review }: { review: Review }) {
  const s = STATUS_LABEL[review.status];
  const started = new Date(review.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d, yyyy")}
          <span className="block text-xs font-normal text-muted-foreground">
            {review.trigger === "scheduled" ? "Weekly review" : `Run by ${review.requestedByName ?? "a team member"}`} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {review.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The advisor is preparing the briefing. This can take several minutes; it appears here when it's ready.
          </p>
        )}
        {review.status === "failed" && <p className="text-sm">{friendlyDieteticsError(review.errorCode)}</p>}
        {review.status === "capped" && (
          <p className="text-xs text-muted-foreground">{dieteticsCappedNote(review.cappedReason)}</p>
        )}
        {review.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This review was stopped before it finished.</p>
        )}
        {review.briefing && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {review.briefing}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DietaryAdvisorInner() {
  const status = useQuery(api.dieteticsAdvisor.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.dieteticsAdvisor.list, {}, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.dieteticsAdvisor.runNow);
  const setWeekly = useMutation(api.dieteticsAdvisor.setWeekly);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({});
      toast.success("Dietary review started. The briefing will appear here when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleWeekly = async (enabled: boolean) => {
    try {
      await setWeekly({ enabled });
      toast.success(enabled ? "Weekly dietary review turned on." : "Weekly dietary review paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Salad className="size-5 text-primary" /> Dietary Advisor
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            The Dietetics And Food Services Advisor covers food safety, therapeutic diets, hydration and kitchen rules, and tells your team what to do.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Run review now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Weekly review (Fridays)</p>
            <p className="text-xs text-muted-foreground">
              {status?.weeklyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each run uses AI credits.`
                : "Off. Turn it on to get a fresh briefing every Friday. Each run uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch
              checked={status.weeklyEnabled}
              onCheckedChange={handleWeekly}
              aria-label="Weekly dietary review"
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
            <EmptyMedia variant="icon"><Salad /></EmptyMedia>
            <EmptyTitle>No briefings yet</EmptyTitle>
            <EmptyDescription>Run a review now, or turn on the weekly review to get a briefing every Friday.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((r) => <ReviewCard key={r._id} review={r} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older briefings</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function DietaryAdvisorPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Salad /></EmptyMedia>
              <EmptyTitle>Sign in to see dietary briefings</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <DietaryAdvisorInner />
      </Authenticated>
    </>
  );
}
