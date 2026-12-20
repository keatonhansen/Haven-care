import { useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { History, Search } from "lucide-react";
import { format } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { dayRange } from "../_lib/format.ts";
import VisitRow from "./visit-row.tsx";

type Mode = "day" | "resident" | "search";

/** Past visits by day, by resident, or by visitor name. */
export default function VisitHistory({ locationId, canDelete }: { locationId: Id<"locations">; canDelete: boolean }) {
  const [mode, setMode] = useState<Mode>("day");
  const [day, setDay] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [leadId, setLeadId] = useState("");
  const [text, setText] = useState("");
  const [search] = useDebounce(text, 300);
  const residents = useQuery(api.visitorLog.residentOptions, mode === "resident" ? { locationId } : "skip");

  const filter =
    mode === "day" && day ? { kind: "day" as const, ...dayRange(day) }
    : mode === "resident" && leadId ? { kind: "resident" as const, leadId: leadId as Id<"leads"> }
    : mode === "search" && search.trim() ? { kind: "search" as const, text: search }
    : null;

  const { results, status, loadMore } = usePaginatedQuery(
    api.visitorLog.history,
    filter ? { locationId, filter } : "skip",
    { initialNumItems: 30 },
  );

  const prompt = mode === "resident" ? "Choose a resident to see who has visited them." : mode === "search" ? "Type a visitor's name to search." : "Pick a day.";

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <SelectTrigger className="sm:w-44 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="day">By day</SelectItem>
            <SelectItem value="resident">By resident</SelectItem>
            <SelectItem value="search">Search visitor name</SelectItem>
          </SelectContent>
        </Select>
        {mode === "day" && <Input type="date" value={day} max={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDay(e.target.value)} className="sm:w-48" />}
        {mode === "resident" && (
          <Select value={leadId || undefined} onValueChange={setLeadId}>
            <SelectTrigger className="sm:w-72 cursor-pointer"><SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} /></SelectTrigger>
            <SelectContent>{residents?.map((r) => <SelectItem key={r._id} value={r._id}>{r.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {mode === "search" && (
          <div className="relative sm:w-72">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Susan Miller" className="pl-8" />
          </div>
        )}
      </div>

      {!filter ? (
        <p className="text-sm text-muted-foreground">{prompt}</p>
      ) : status === "LoadingFirstPage" ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
      ) : status === "Exhausted" && results.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><History /></EmptyMedia>
            <EmptyTitle>No visits found</EmptyTitle>
            <EmptyDescription>{mode === "day" ? "Nobody signed in on this day." : mode === "resident" ? "Nobody has signed in to see this resident yet." : "No visitor matches that name."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {results.map((v) => <VisitRow key={v._id} visit={v} canDelete={canDelete} showDate={mode !== "day"} />)}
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
