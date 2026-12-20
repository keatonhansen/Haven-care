import { usePaginatedQuery } from "convex/react";
import { History } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import LeaveCard from "./leave-card.tsx";

type Props = {
  locationId: Id<"locations">;
  canCheck: boolean;
  canDelete: boolean;
  onEdit: (row: Doc<"resident_leaves">) => void;
};

/** Every hospital stay and leave at the community, newest first. */
export default function LeaveHistory({ locationId, canCheck, canDelete, onEdit }: Props) {
  const { results, status, loadMore } = usePaginatedQuery(api.residentLeaves.history, { locationId }, { initialNumItems: 30 });

  if (status === "LoadingFirstPage") {
    return <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44 w-full" />)}</div>;
  }
  if (status === "Exhausted" && results.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><History /></EmptyMedia>
          <EmptyTitle>Nothing logged yet</EmptyTitle>
          <EmptyDescription>Every hospital transfer and leave of absence shows up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {results.map((row) => <LeaveCard key={row._id} row={row} canCheck={canCheck} canDelete={canDelete} onEdit={() => onEdit(row)} />)}
      </div>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => loadMore(30)} disabled={status === "LoadingMore"} className="cursor-pointer">
            {status === "LoadingMore" && <Spinner />}Load more
          </Button>
        </div>
      )}
    </div>
  );
}
