import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { format, formatDistanceToNow } from "date-fns";
import { CalendarClock, HardHat, Play } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { friendlySupervisorError, supervisorCappedNote } from "@/convex/maintenanceSupervisorLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import type { StatusTone } from "@/lib/status-tones.ts";

type Review = Doc<"maintenance_supervisor_reviews">;

const STATUS_LABEL: Record<Review["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Reviewing" },
  completed: { tone: "success", label: "Done" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

/** Our own codes keep their message; agent codes get a friendly sentence. */
function errorMessage(error: unknown): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data: { code?: unknown; message?: unknown } = error.data;
    const ownCodes = ["CONFLICT", "FORBIDDEN", "UNAUTHENTICATED", "BAD_REQUEST"];
    if (typeof data.code === "string" && ownCodes.includes(data.code)) {
      return typeof data.message === "string" ? data.message : "You can't run the maintenance review.";
    }
    return friendlySupervisorError(typeof data.code === "string" ? data.code : null);
  }
  return friendlySupervisorError(null);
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
            {review.trigger === "scheduled" ? "Daily review" : `Run by ${review.requestedByName ?? "staff"}`} ·{" "}
            {review.openOrderCount} open work orders · {review.taskCount} PM tasks due ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {review.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The Maintenance Supervisor is reviewing the building. This can take a few minutes; the report appears here when it's ready.
          </p>
        )}
        {review.status === "failed" && <p className="text-sm">{friendlySupervisorError(review.errorCode)}</p>}
        {review.status === "capped" && (
          <p className="text-xs text-muted-foreground">{supervisorCappedNote(review.cappedReason)}</p>
        )}
        {review.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This review was stopped before it finished.</p>
        )}
        {review.report && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {review.report}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SupervisorInner() {
  const { homeId, choose } = useHomeCommunity();
  const locationId: Id<"locations"> | undefined = homeId ?? undefined;
  const status = useQuery(api.maintenanceSupervisor.status, { locationId });
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.maintenanceSupervisor.list, { locationId }, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.maintenanceSupervisor.runNow);
  const setDaily = useMutation(api.maintenanceSupervisor.setDaily);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({ locationId });
      toast.success("Maintenance review started. The report will appear here when it's ready.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleDaily = async (enabled: boolean) => {
    try {
      await setDaily({ locationId, enabled });
      toast.success(enabled ? "Daily maintenance review turned on." : "Daily maintenance review paused.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <HardHat className="size-5 text-primary" /> Maintenance Supervisor
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            The Maintenance And Building Supervisor reviews open work orders and overdue preventive maintenance, then
            lists what to do today, this week, and what a surveyor would flag.
          </p>
        </div>
        <CommunityPicker value={status?.locationId ?? homeId ?? null} onChange={choose} />
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Review now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Daily review (every morning)</p>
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
              aria-label="Daily maintenance review"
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
            <EmptyMedia variant="icon"><HardHat /></EmptyMedia>
            <EmptyTitle>No maintenance reviews yet</EmptyTitle>
            <EmptyDescription>Review now, or turn on the daily review to get a report every morning.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((r) => <ReviewCard key={r._id} review={r} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older reviews</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function MaintenanceSupervisorPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><HardHat /></EmptyMedia>
              <EmptyTitle>Sign in to see maintenance reviews</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <SupervisorInner />
      </Authenticated>
    </>
  );
}
