import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ArrowRight, FileDown, Plus, Replace } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MENU_RULE, SUBSTITUTION_RETENTION_DAYS } from "@/convex/diningLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { printSubstitutions } from "../_lib/menu-print.ts";
import { runPdf } from "@/lib/pdf.ts";

type MenuMeal = "Breakfast" | "Lunch" | "Dinner";
const MEALS: MenuMeal[] = ["Breakfast", "Lunch", "Dinner"];

function SubstitutionDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const [today] = useState(todayLocal);
  const menu = useQuery(api.menuCycle.today, { today });
  const add = useMutation(api.menuCycle.addSubstitution);
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<MenuMeal>("Dinner");
  const [planned, setPlanned] = useState("");
  const [served, setServed] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // Suggestions from today's planned menu
  const options = date === today ? (menu?.[meal] ?? []).filter((i) => i.type === "entree").map((i) => i.name) : [];

  const save = async () => {
    setBusy(true);
    try {
      await add({ locationId, date, meal, planned, served, reason: reason.trim() || undefined });
      toast.success("Substitution logged");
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
          <DialogTitle>Log a substitution</DialogTitle>
          <DialogDescription>Record any planned item that was swapped for something else when served.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sb-date">Date served</Label>
              <Input id="sb-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Meal</Label>
              <Select value={meal} onValueChange={(v) => setMeal(v as MenuMeal)}>
                <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{MEALS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sb-planned">Planned</Label>
            <Input id="sb-planned" list="sb-options" value={planned} onChange={(e) => setPlanned(e.target.value)} placeholder="Grilled salmon" />
            <datalist id="sb-options">{options.map((o) => <option key={o} value={o} />)}</datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sb-served">Served instead</Label>
            <Input id="sb-served" value={served} onChange={(e) => setServed(e.target.value)} placeholder="Baked cod" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sb-reason">Reason</Label>
            <Input id="sb-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Delivery short on salmon" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!planned.trim() || !served.trim() || !date || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Substitutions actually served, kept for 3 months. */
export default function SubstitutionLog({ locationId, locationName }: { locationId: Id<"locations"> | undefined; locationName: string }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.menuCycle.listSubstitutions, { locationId, today });
  const [adding, setAdding] = useState(false);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  if (data === null || !data.locationId) return <p className="text-sm text-muted-foreground">Pick a community to see its log.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm text-muted-foreground">
          Showing the last {SUBSTITUTION_RETENTION_DAYS} days. Older entries stay on file. {MENU_RULE}
        </p>
        {data.rows.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => runPdf(() => printSubstitutions(data.rows, locationName))} className="cursor-pointer"><FileDown className="w-4 h-4" />Print</Button>
        )}
        <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log substitution</Button>
      </div>
      {data.rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Replace /></EmptyMedia>
            <EmptyTitle>No substitutions logged</EmptyTitle>
            <EmptyDescription>When the kitchen serves something other than the planned menu, log it here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="border rounded-xl bg-card divide-y overflow-hidden">
          {data.rows.map((r) => (
            <div key={r._id} className="px-4 py-2.5 space-y-0.5">
              <p className="text-xs text-muted-foreground">{dateLabel(r.date)} · {r.meal} · {r.recordedByName}</p>
              <p className="text-sm flex flex-wrap items-center gap-1.5">
                <span className="line-through text-muted-foreground">{r.planned}</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="font-medium">{r.served}</span>
              </p>
              {r.reason && <p className="text-xs italic text-muted-foreground">{r.reason}</p>}
            </div>
          ))}
        </div>
      )}
      {adding && <SubstitutionDialog locationId={data.locationId} onClose={() => setAdding(false)} />}
    </div>
  );
}
