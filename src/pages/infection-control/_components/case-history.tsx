import { usePaginatedQuery } from "convex/react";
import { History } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import CaseCard from "./case-card.tsx";

/** Every case for the community, newest onset first. */
export default function CaseHistory({
  locationId, canDelete, onEdit,
}: { locationId: Id<"locations">; canDelete: boolean; onEdit: (row: Doc<"infection_cases">) => void }) {
  const { results, status, loadMore } = usePaginatedQuery(api.infectionControl.history, { locationId }, { initialNumItems: 30 });

  if (status === "LoadingFirstPage") {
    return <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}</div>;
  }
  if (status === "Exhausted" && results.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><History /></EmptyMedia>
          <EmptyTitle>No cases logged yet</EmptyTitle>
          <EmptyDescription>Every infection you log, open or resolved, shows up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {results.map((row) => <CaseCard key={row._id} row={row} canDelete={canDelete} onEdit={() => onEdit(row)} />)}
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
