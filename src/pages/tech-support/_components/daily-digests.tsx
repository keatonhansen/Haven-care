import { usePaginatedQuery } from "convex/react";
import { CalendarClock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import RunCard from "./run-card.tsx";

/** Leader-only: the scheduled daily review of everyone's issues. */
export default function DailyDigests() {
  const { results, status, loadMore } = usePaginatedQuery(
    api.techSupport.listDigests, {}, { initialNumItems: 5 },
  );
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <CalendarClock className="size-5 text-primary" /> Daily review
        </h2>
        <p className="text-sm text-muted-foreground text-pretty">
          Each afternoon, Tech Support reviews the past day's issues and points out recurring problems. Skipped on days with no issues.
        </p>
      </div>
      {status === "LoadingFirstPage" ? (
        <Skeleton className="h-28 w-full" />
      ) : results.length === 0 && status === "Exhausted" ? (
        <p className="text-sm text-muted-foreground">No daily reviews yet. The first one runs after staff submit an issue.</p>
      ) : (
        <div className="space-y-3">
          {results.map((d) => (
            <RunCard
              key={d._id}
              title="Daily review"
              subtitle={`${d.issueCount} issue${d.issueCount === 1 ? "" : "s"}`}
              startedAt={d.startedAt}
              status={d.status}
              answer={d.digest}
              errorCode={d.errorCode}
              cappedReason={d.cappedReason}
              runningText="Reviewing the past day's issues. The summary appears here when it's ready."
            />
          ))}
          {status === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(5)} className="cursor-pointer">Load older reviews</Button>
          )}
        </div>
      )}
    </section>
  );
}
