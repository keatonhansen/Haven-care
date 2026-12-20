import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { BoardRow } from "@/convex/training.ts";
import {
  CORE_COMPETENCIES, INSERVICE_TOPICS, KIND_LABELS, ONLINE_METHOD, ORIENTATION_ITEMS, TRAINING_KINDS, type TrainingKind,
} from "@/convex/trainingLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import ChipGrid from "@/components/training/chip-grid.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Props = {
  locationId: Id<"locations">;
  staff: BoardRow[];
  defaultTrainer: string;
  initialKind?: TrainingKind;
  initialAttendees?: Id<"users">[];
  onClose: () => void;
};

const METHODS = ["In person, group", "In person, one-on-one", ONLINE_METHOD, "Self-study", "Presentation"];

const ITEMS_FOR: Partial<Record<TrainingKind, readonly { key: string; label: string }[]>> = {
  orientation: ORIENTATION_ITEMS,
  inservice: INSERVICE_TOPICS,
  competency: CORE_COMPETENCIES,
};

export default function SessionDialog({ locationId, staff, defaultTrainer, initialKind, initialAttendees, onClose }: Props) {
  const create = useMutation(api.training.createSession);
  const [kind, setKind] = useState<TrainingKind>(initialKind ?? "inservice");
  const [date, setDate] = useState(todayLocal());
  const [title, setTitle] = useState("");
  const [hours, setHours] = useState("");
  const [trainer, setTrainer] = useState(defaultTrainer);
  const [method, setMethod] = useState(METHODS[0]);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Set<string>>(new Set());
  const [attendees, setAttendees] = useState<Set<Id<"users">>>(new Set(initialAttendees ?? []));
  const [search, setSearch] = useState("");
  const [sign, setSign] = useState(true);
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? staff.filter((s) => s.name.toLowerCase().includes(q)) : staff;
  }, [search, staff]);
  const choices = ITEMS_FOR[kind];

  const toggle = <T,>(set: Set<T>, key: T) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  };

  const changeKind = (k: TrainingKind) => {
    setKind(k);
    setItems(new Set());
  };

  const submit = async () => {
    const h = hours.trim() === "" ? undefined : Number(hours);
    if (h !== undefined && !(h > 0)) return toast.error("Hours must be a number above 0");
    if (!title.trim()) return toast.error("Describe the training activity");
    if (choices && items.size === 0) return toast.error(`Pick what this ${KIND_LABELS[kind].toLowerCase()} covered`);
    if (attendees.size === 0) return toast.error("Add at least one attendee");
    setBusy(true);
    try {
      const pick = [...items];
      await create({
        locationId, kind, date, title, hours: h, trainerName: trainer, method, notes: notes || undefined,
        topics: kind === "inservice" ? pick : [], competencies: kind === "competency" ? pick : [], orientationItems: kind === "orientation" ? pick : [],
        attendeeIds: [...attendees], supervisorSign: sign,
      });
      toast.success(`Training recorded for ${attendees.size} staff`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the training"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record training</DialogTitle>
          <DialogDescription>Each attendee gets a line on their state training record. They sign their own line from the Training page.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {TRAINING_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => changeKind(k)}
                className={cn("rounded-lg border px-2 py-2 text-xs font-medium cursor-pointer transition-colors", kind === k ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted")}
              >
                {KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="t-title">Specific training activity</Label>
              <Input id="t-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Safe transfers and fall prevention" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-date">Date</Label>
              <Input id="t-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-hours">Hours{kind === "one_on_one" || kind === "admin_ce" ? "" : " (optional)"}</Label>
              <Input id="t-hours" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="1.5" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-trainer">Led by</Label>
              <Input id="t-trainer" value={trainer} onChange={(e) => setTrainer(e.target.value)} placeholder="Jane Smith, RN" />
            </div>
            <div className="space-y-1.5">
              <Label>How it was delivered</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {choices && (
            <div className="space-y-2">
              <Label>What it covered</Label>
              <ChipGrid items={choices} selected={items} onToggle={(k) => setItems((s) => toggle(s, k))} />
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label>Attendees ({attendees.size})</Label>
              <div className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs cursor-pointer" onClick={() => setAttendees(new Set(shown.map((s) => s.userId)))}>Select all</Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs cursor-pointer" onClick={() => setAttendees(new Set())}>Clear</Button>
              </div>
            </div>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff..." className="h-9" />
            <div className="max-h-48 overflow-y-auto rounded-lg border divide-y">
              {shown.map((s) => (
                <label key={s.userId} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                  <Checkbox checked={attendees.has(s.userId)} onCheckedChange={() => setAttendees((a) => toggle(a, s.userId))} />
                  <span className="flex-1 truncate">{s.name}</span>
                  <span className="text-xs text-muted-foreground">{s.title ?? s.role?.replace(/_/g, " ")}</span>
                </label>
              ))}
              {shown.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No staff match.</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="t-notes">Notes (optional)</Label>
            <Textarea id="t-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-sm cursor-pointer">
            <span>Sign as supervisor now</span>
            <Switch checked={sign} onCheckedChange={setSign} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save training</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
