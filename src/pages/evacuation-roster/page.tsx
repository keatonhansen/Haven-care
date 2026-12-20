import { useLogRosterPrint } from "@/hooks/use-record-access-log.ts";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { AlertTriangle, Printer, Search, Siren } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { staffNeeded } from "@/convex/evacuationLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import RosterList from "./_components/roster-list.tsx";
import PrintRoster from "./_components/print-roster.tsx";
import NeedsDialog from "./_components/needs-dialog.tsx";
import type { RosterRow } from "./_lib/roster.ts";

type Filter = "all" | "assist" | "unset";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everyone" },
  { id: "assist", label: "Needs help" },
  { id: "unset", label: "Not set" },
];

/** Live evacuation roster: every resident's room, help needed to get out, and code status. */
export default function EvacuationRosterPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const data = useQuery(api.evacuation.roster, { locationId: picked ?? homeId });
  useLogRosterPrint("Evacuation roster", data?.rows.length);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<RosterRow | null>(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (q && !`${r.name} ${r.preferredName ?? ""} ${r.unit ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter === "assist") return staffNeeded(r.assistance) > 0 || !r.assistance;
      if (filter === "unset") return r.assistanceSource !== "profile";
      return true;
    });
  }, [data, filter, search]);

  const stats = useMemo(() => {
    const inside = (data?.rows ?? []).filter((r) => !r.out);
    return [
      { label: "In the building", value: inside.length },
      { label: "Need staff help", value: inside.filter((r) => staffNeeded(r.assistance) > 0).length },
      { label: "Staff needed to evacuate", value: inside.reduce((n, r) => n + (r.assistance ? staffNeeded(r.assistance) : 1), 0) },
      { label: "Help level not set", value: inside.filter((r) => !r.assistance).length, alert: true },
    ];
  }, [data]);

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="no-print flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Siren className="w-6 h-6 text-red-700" />Evacuation Roster</h1>
            <p className="text-sm text-muted-foreground">
              Every resident's room, the help they need to get out, and code status. Updates the moment anything changes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={picked ?? homeId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            <Button size="sm" onClick={() => window.print()} disabled={!data?.rows.length} className="cursor-pointer bg-red-600 hover:bg-red-700 text-white">
              <Printer className="w-4 h-4" />Print roster
            </Button>
          </div>
        </div>

        {data === undefined ? (
          <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see its evacuation roster.</p>
        ) : (
          <>
            <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stats.map((s) => (
                <Card key={s.label} className="py-4">
                  <CardContent className="px-4">
                    <p className={cn("text-2xl font-semibold tabular-nums", s.alert && s.value > 0 && "text-destructive")}>{s.value}</p>
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <p className="no-print text-xs text-muted-foreground">
              {data.lastDrillOn ? `Last fire drill ${displayDate(data.lastDrillOn)}. ` : "No fire drill recorded yet. "}
              Help levels marked "from last drill" haven't been confirmed{data.canEdit ? " — tap Edit to set them." : " by nursing yet."}
            </p>
            {data.truncated && (
              <p className="no-print flex items-center gap-1.5 text-sm text-destructive">
                <AlertTriangle className="w-4 h-4" />Showing the first 500 residents only.
              </p>
            )}

            <div className="no-print flex flex-wrap items-center gap-2">
              {FILTERS.map((f) => (
                <Button key={f.id} size="sm" variant={filter === f.id ? "default" : "ghost"} onClick={() => setFilter(f.id)} className="cursor-pointer">
                  {f.label}
                </Button>
              ))}
              <div className="relative ml-auto w-full sm:w-56">
                <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or unit" className="pl-8 h-9" />
              </div>
            </div>

            {data.rows.length === 0 ? (
              <Empty className="border rounded-xl no-print">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Siren /></EmptyMedia>
                  <EmptyTitle>No current residents</EmptyTitle>
                  <EmptyDescription>Residents appear here once they're marked as moved in.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : rows.length === 0 ? (
              <Empty className="border rounded-xl no-print">
                <EmptyHeader>
                  <EmptyTitle>Nothing here</EmptyTitle>
                  <EmptyDescription>No residents match this filter.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <RosterList rows={rows} canEdit={data.canEdit} onEdit={setEditing} />
            )}

            <PrintRoster locationName={data.locationName} rows={data.rows} />
            <NeedsDialog row={editing} onClose={() => setEditing(null)} />
          </>
        )}
      </div>
    </div>
  );
}
