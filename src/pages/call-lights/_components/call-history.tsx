import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { History } from "lucide-react";
import { format } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { daysRange } from "../_lib/call-light-lib.ts";
import CallRow from "./call-row.tsx";

/** Every call on one day, newest first. */
export default function CallHistory({ locationId, goalMinutes, canManage }: { locationId: Id<"locations">; goalMinutes: number; canManage: boolean }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [day, setDay] = useState(today);
  const { results, status, loadMore } = usePaginatedQuery(
    api.callLights.history,
    day ? { locationId, ...daysRange(day, day) } : "skip",
    { initialNumItems: 40 },
  );

  return (
    <div className="space-y-4">
      <Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} className="sm:w-48" aria-label="Day" />
      {!day ? (
        <p className="text-sm text-muted-foreground">Pick a day.</p>
      ) : status === "LoadingFirstPage" ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : status === "Exhausted" && results.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><History /></EmptyMedia>
            <EmptyTitle>No calls on this day</EmptyTitle>
            <EmptyDescription>Calls started on the live board or entered from the printout will show here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {results.map((c) => <CallRow key={c._id} call={c} goalMinutes={goalMinutes} canDelete={canManage} />)}
          {(status === "CanLoadMore" || status === "LoadingMore") && (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" onClick={() => loadMore(40)} disabled={status === "LoadingMore"} className="cursor-pointer">
                {status === "LoadingMore" && <Spinner />}Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
