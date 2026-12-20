import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Apple } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MENU_RULE, type ConsultStatus } from "@/convex/diningLogic.ts";
import type { ConsultRow } from "@/convex/dietConsults.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";

const STATUS: Record<ConsultStatus, { label: string; className: string }> = {
  overdue: { label: "Overdue", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  never: { label: "No consult on file", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  due_soon: { label: "Due soon", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  current: { label: "Current", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
};

function ConsultDialog({ row, lastDietitian, onClose }: { row: ConsultRow; lastDietitian: string; onClose: () => void }) {
  const record = useMutation(api.dietConsults.record);
  const [date, setDate] = useState(todayLocal());
  const [name, setName] = useState(lastDietitian);
  const [recs, setRecs] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await record({ leadId: row.leadId, consultDate: date, dietitianName: name, recommendations: recs.trim() || undefined });
      toast.success("Consult recorded");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dietitian consult · {row.name}</DialogTitle>
          <DialogDescription>Diet on file: {row.diet}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="dc-date">Consult date</Label>
              <Input id="dc-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dc-name">Dietitian</Label>
              <Input id="dc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Maria Lopez, RD" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dc-recs">Recommendations</Label>
            <Textarea id="dc-recs" rows={3} value={recs} onChange={(e) => setRecs(e.target.value)} placeholder="Continue 2g sodium. Weight stable. Add evening snack." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!name.trim() || !date || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save consult</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Residents on therapeutic diets need a dietitian consult at least every quarter. */
export default function DietConsults({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.dietConsults.board, { locationId, today });
  const [open, setOpen] = useState<ConsultRow | null>(null);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  if (data === null || !data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its residents.</p>;
  const due = data.rows.filter((r) => r.status === "overdue" || r.status === "never").length;
  const lastDietitian = data.rows.find((r) => r.last)?.last?.dietitianName ?? "";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Every resident on a therapeutic diet (anything other than regular) needs a dietitian consult at least every 3 months. {MENU_RULE}
      </p>
      <div className="grid gap-3 grid-cols-2">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">On therapeutic diets</p>
          <p className="text-lg font-semibold tabular-nums">{data.rows.length}</p>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Need a consult now</p>
          <p className={cn("text-lg font-semibold tabular-nums", due > 0 && "text-red-700 dark:text-red-400")}>{due}</p>
        </div>
      </div>
      {data.rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Apple /></EmptyMedia>
            <EmptyTitle>No therapeutic diets</EmptyTitle>
            <EmptyDescription>Residents appear here when their diet restriction is set to something other than regular.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="border rounded-xl bg-card divide-y overflow-hidden">
          {data.rows.map((r) => (
            <div key={r.leadId} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <div className="flex-1 min-w-40">
                <p className="text-sm font-medium">{r.room ? `${r.room} · ` : ""}{r.name}</p>
                <p className="text-xs text-muted-foreground">
                  {r.diet}{r.last ? ` · last seen ${dateLabel(r.last.consultDate)} by ${r.last.dietitianName}` : ""}
                  {r.dueDate ? ` · due ${dateLabel(r.dueDate)}` : ""}
                </p>
              </div>
              <Badge className={STATUS[r.status].className}>{STATUS[r.status].label}</Badge>
              {data.canRecord && <Button size="sm" variant="ghost" onClick={() => setOpen(r)} className="cursor-pointer">Record consult</Button>}
            </div>
          ))}
        </div>
      )}
      {open && <ConsultDialog row={open} lastDietitian={lastDietitian} onClose={() => setOpen(null)} />}
    </div>
  );
}
