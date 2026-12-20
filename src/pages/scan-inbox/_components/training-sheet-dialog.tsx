import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { ExternalLink, Plus, UserCheck, UserX } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KIND_LABELS, ONLINE_METHOD, TRAINING_KINDS, type TrainingKind } from "@/convex/trainingLogic.ts";
import { ITEMS_FOR, trainingProblem } from "@/convex/trainingScanLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import ChipGrid from "@/components/training/chip-grid.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { InboxRow, Person } from "../_lib/inbox.ts";

const METHODS = ["In person, group", "In person, one-on-one", ONLINE_METHOD, "Self-study", "Presentation"];
const NONE = "none";

type Line = { written: string | null; userId: string };

type Props = { row: InboxRow; staff: Person[]; onClose: () => void };

function initialLines(row: InboxRow): Line[] {
  return (row.training?.attendees ?? []).map((a) => ({ written: a.written, userId: a.userId ?? NONE }));
}

/** Confirms what the reader found on a sign-in sheet, then records the training for every matched person. */
export default function TrainingSheetDialog({ row, staff, onClose }: Props) {
  const record = useMutation(api.trainingScan.recordFromScan);
  const t = row.training;
  const [kind, setKind] = useState<TrainingKind>(t?.kind ?? "inservice");
  const [title, setTitle] = useState(t?.title ?? "");
  const [date, setDate] = useState(t?.date ?? "");
  const [hours, setHours] = useState(t?.hours ? String(t.hours) : "");
  const [trainer, setTrainer] = useState(t?.trainerName ?? "");
  const [method, setMethod] = useState(METHODS[0]);
  const [items, setItems] = useState<Set<string>>(new Set([...(t?.topics ?? []), ...(t?.competencies ?? []), ...(t?.orientationItems ?? [])]));
  const [lines, setLines] = useState<Line[]>(() => initialLines(row));
  const [sign, setSign] = useState(true);
  const [busy, setBusy] = useState(false);

  const choices = ITEMS_FOR[kind];
  const attendeeIds = useMemo(() => [...new Set(lines.map((l) => l.userId).filter((id) => id !== NONE))], [lines]);
  const unmatched = lines.filter((l) => l.userId === NONE).length;
  const hoursNum = hours.trim() === "" ? undefined : Number(hours);
  const problem = trainingProblem({
    kind, title, date, hours: hoursNum, trainerName: trainer,
    itemCount: choices ? items.size : 1, attendeeCount: attendeeIds.length,
  });

  const setLine = (i: number, userId: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, userId } : l)));
  const toggleItem = (k: string) => setItems((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const submit = async () => {
    if (problem) return toast.error(problem);
    setBusy(true);
    try {
      const pick = choices ? [...items].filter((k) => choices.some((c) => c.key === k)) : [];
      const res = await record({
        id: row._id, kind, title, date, hours: hoursNum, trainerName: trainer, method,
        topics: kind === "inservice" ? pick : [], competencies: kind === "competency" ? pick : [], orientationItems: kind === "orientation" ? pick : [],
        attendeeIds: attendeeIds as Id<"users">[], supervisorSign: sign,
      });
      toast.success(`Recorded "${res.title}" for ${res.attendees} staff`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't record the training"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record training from scan</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2">
            Check what was read from the sheet. Each matched person gets a line on their training record.
            {row.fileUrl && (
              <a href={row.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex cursor-pointer items-center gap-1 text-primary hover:underline">
                Open the scan<ExternalLink className="size-3" />
              </a>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {TRAINING_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => { setKind(k); setItems(new Set()); }}
                className={cn("rounded-lg border px-2 py-2 text-xs font-medium cursor-pointer transition-colors", kind === k ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted")}
              >
                {KIND_LABELS[k]}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ts-title">Training topic</Label>
              <Input id="ts-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Fall prevention and safe transfers" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts-date">Date</Label>
              <Input id="ts-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts-hours">Hours{kind === "one_on_one" || kind === "admin_ce" ? "" : " (optional)"}</Label>
              <Input id="ts-hours" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="1" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts-trainer">Led by</Label>
              <Input id="ts-trainer" value={trainer} onChange={(e) => setTrainer(e.target.value)} placeholder="Jane Smith, RN" />
            </div>
            <div className="space-y-1.5">
              <Label>How it was delivered</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>

          {choices && (
            <div className="space-y-2">
              <Label>What it covered</Label>
              <ChipGrid items={choices} selected={items} onToggle={toggleItem} />
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label>Names on the sheet ({attendeeIds.length} matched)</Label>
              <Button type="button" size="sm" variant="ghost" className="h-7 text-xs cursor-pointer" onClick={() => setLines((ls) => [...ls, { written: null, userId: NONE }])}>
                <Plus className="size-3.5" />Add someone
              </Button>
            </div>
            {unmatched > 0 && (
              <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">
                {unmatched} name{unmatched === 1 ? "" : "s"} didn't match anyone. Pick the right person, or leave as "Skip" and they won't be recorded.
              </p>
            )}
            <div className="max-h-72 overflow-y-auto rounded-lg border divide-y">
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[auto_1fr] items-center gap-2 px-3 py-2 sm:grid-cols-[auto_1fr_1fr]">
                  {l.userId === NONE ? <UserX className="size-4 text-amber-700" /> : <UserCheck className="size-4 text-emerald-700" />}
                  <p className="truncate text-sm text-muted-foreground">{l.written ? `"${l.written}"` : "Added by hand"}</p>
                  <Select value={l.userId} onValueChange={(id) => setLine(i, id)}>
                    <SelectTrigger className="col-span-2 w-full cursor-pointer sm:col-span-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Skip</SelectItem>
                      {staff.map((s) => <SelectItem key={s._id} value={s._id}>{s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              {lines.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No names were read. Add each person who attended.</p>}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-sm cursor-pointer">
            <span>Sign as supervisor now</span>
            <Switch checked={sign} onCheckedChange={setSign} />
          </label>
        </div>

        <DialogFooter className="gap-2 sm:items-center">
          {problem && <p className="text-xs text-muted-foreground sm:mr-auto">{problem}</p>}
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || !!problem} className="cursor-pointer">
            {busy && <Spinner />}Record for {attendeeIds.length} staff
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
