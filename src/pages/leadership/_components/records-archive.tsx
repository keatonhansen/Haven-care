import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Archive, Download, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { RetentionStatus } from "@/convex/recordsRetentionLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { dayLabel, errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { downloadArchive } from "../_lib/archive-zip.ts";

type Kind = "staff" | "resident";
type Row = { _id: string; name: string; title: string | null; reason: string | null; endDate: string | null; keepUntil: string | null; status: RetentionStatus };

const STATUS: Record<RetentionStatus, { text: string; variant: "secondary" | "default" | "destructive" }> = {
  keep: { text: "Keep", variant: "secondary" },
  eligible: { text: "Can be destroyed", variant: "default" },
  no_date: { text: "Date missing", variant: "destructive" },
};

/** Former staff and discharged residents, kept 4 years, with a full ZIP export of each record. */
export default function RecordsArchive({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.recordsArchive.overview, { locationId, today });
  const exportBundle = useMutation(api.recordsArchive.exportBundle);
  const [kind, setKind] = useState<Kind>("resident");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  if (data === undefined) return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>;
  if (data === null || !data.allowed) return <p className="text-sm text-muted-foreground">Only administrators can open the records archive.</p>;

  const rows: Row[] = (kind === "staff" ? data.staff : data.residents)
    .filter((r) => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()));

  const download = async (r: Row) => {
    setBusyId(r._id);
    try {
      const bundle = await exportBundle({ kind, id: r._id });
      const { missing } = await downloadArchive(bundle, kind);
      if (missing) toast.warning(`Downloaded, but ${missing} file${missing === 1 ? "" : "s"} couldn't be fetched`);
      else toast.success("Record downloaded");
    } catch (err) {
      toast.error(errorText(err, "Couldn't export the record"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Records are kept 4 years after an employee's last day or a resident's discharge (Utah R432-270-20). Download a complete record as a ZIP to save in your files.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border p-0.5">
          {(["resident", "staff"] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)}
              className={`rounded-md px-3 py-1.5 text-sm cursor-pointer ${kind === k ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
              {k === "resident" ? `Discharged residents (${data.residents.length})` : `Former staff (${data.staff.length})`}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-48">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" className="pl-9" />
        </div>
      </div>
      {rows.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Archive /></EmptyMedia>
            <EmptyTitle>{kind === "staff" ? "No former staff" : "No discharged residents"}</EmptyTitle>
            <EmptyDescription>{kind === "staff" ? "When employment ends, the personnel file moves here." : "Residents moved out appear here with their retention date."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="rounded-xl border divide-y">
          {rows.map((r) => (
            <div key={r._id} className="p-3 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-52">
                <p className="text-sm font-medium">{r.name}{r.title && <span className="font-normal text-muted-foreground"> · {r.title}</span>}</p>
                <p className="text-xs text-muted-foreground">
                  {r.endDate ? `${kind === "staff" ? "Left" : "Discharged"} ${dayLabel(r.endDate.slice(0, 10))} · keep until ${dayLabel(r.keepUntil!)}` : `No ${kind === "staff" ? "last day" : "move-out date"} recorded. Add it so the 4-year clock starts`}
                  {r.reason && ` · ${r.reason}`}
                </p>
              </div>
              <Badge variant={STATUS[r.status].variant} className="text-[10px]">{STATUS[r.status].text}</Badge>
              <Button size="sm" variant="secondary" disabled={busyId !== null} onClick={() => download(r)} className="cursor-pointer">
                {busyId === r._id ? <Spinner /> : <Download className="w-4 h-4" />}ZIP
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
