import { Skeleton } from "@/components/ui/skeleton.tsx";

/** Placeholder shown while a page's code downloads. */
export default function PageLoading() {
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-4" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
