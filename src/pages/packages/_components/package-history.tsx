import { useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { History } from "lucide-react";
import { format } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import PackageRow from "@/components/packages/package-row.tsx";
import { dayRange } from "@/pages/visitors/_lib/format.ts";

type Mode = "day" | "resident";

/** Everything received on a day, or everything for one resident. */
export default function PackageHistory({ locationId, canDelete }: { locationId: Id<"locations">; canDelete: boolean }) {
  const [mode, setMode] = useState<Mode>("day");
  const [day, setDay] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [leadId, setLeadId] = useState("");
  const [now] = useState(() => Date.now());
  const residents = useQuery(api.visitorLog.residentOptions, mode === "resident" ? { locationId } : "skip");

  const filter =
    mode === "day" && day ? { kind: "day" as const, ...dayRange(day) }
    : mode === "resident" && leadId ? { kind: "resident" as const, leadId: leadId as Id<"leads"> }
    : null;

  const { results, status, loadMore } = usePaginatedQuery(api.packageLog.history, filter ? { locationId, filter } : "skip", { initialNumItems: 30 });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <SelectTrigger className="sm:w-44 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="day">Received on a day</SelectItem>
            <SelectItem value="resident">By resident</SelectItem>
          </SelectContent>
        </Select>
        {mode === "day" && <Input type="date" value={day} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDay(e.target.value)} className="sm:w-48" />}
        {mode === "resident" && (
          <Select value={leadId || undefined} onValueChange={setLeadId}>
            <SelectTrigger className="sm:w-72 cursor-pointer"><SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} /></SelectTrigger>
            <SelectContent>{residents?.map((r) => <SelectItem key={r._id} value={r._id}>{r.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
      </div>

      {!filter ? (
        <p className="text-sm text-muted-foreground">{mode === "resident" ? "Choose a resident to see their deliveries." : "Pick a day."}</p>
      ) : status === "LoadingFirstPage" ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
      ) : status === "Exhausted" && results.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><History /></EmptyMedia>
            <EmptyTitle>Nothing found</EmptyTitle>
            <EmptyDescription>{mode === "day" ? "Nothing was logged on this day." : "No packages or mail have been logged for this resident."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {results.map((p) => <PackageRow key={p._id} item={p} canDelete={canDelete} showResident={mode === "day"} now={now} />)}
          {(status === "CanLoadMore" || status === "LoadingMore") && (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" onClick={() => loadMore(30)} disabled={status === "LoadingMore"} className="cursor-pointer">
                {status === "LoadingMore" && <Spinner />}Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
