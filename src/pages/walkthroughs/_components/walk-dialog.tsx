import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Camera, CheckCircle2, MinusCircle, Wrench, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WALK_AREAS, WALK_ITEMS, WALKER_LABELS, type ResultStatus, type Walker } from "@/convex/walkthroughLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { cn } from "@/lib/utils.ts";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Priority = "normal" | "urgent";
type Answer = { status: ResultStatus | null; note: string; photo: Id<"_storage"> | null; order: Priority | null };
const EMPTY: Answer = { status: null, note: "", photo: null, order: null };

const STATUS_BUTTONS: { status: ResultStatus; label: string; icon: typeof CheckCircle2; on: string }[] = [
  { status: "ok", label: "OK", icon: CheckCircle2, on: "bg-emerald-700 text-white hover:bg-emerald-600/90 dark:bg-emerald-500" },
  { status: "issue", label: "Problem", icon: XCircle, on: "bg-destructive text-white hover:bg-destructive/90" },
  { status: "na", label: "N/A", icon: MinusCircle, on: "bg-muted-foreground text-background hover:bg-muted-foreground/90" },
];

function ItemRow({ label, answer, onChange, uploading, onPhoto }: {
  label: string; answer: Answer; onChange: (patch: Partial<Answer>) => void; uploading: boolean; onPhoto: (f: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-40 text-sm">{label}</p>
        <div className="flex gap-1">
          {STATUS_BUTTONS.map((b) => (
            <Button
              key={b.status} size="sm" variant="ghost" aria-pressed={answer.status === b.status}
              className={cn("h-8 px-2.5 cursor-pointer", answer.status === b.status && b.on)}
              onClick={() => onChange({ status: answer.status === b.status ? null : b.status, ...(b.status !== "issue" && { order: null }) })}
            >
              <b.icon className="w-4 h-4" />{b.label}
            </Button>
          ))}
        </div>
      </div>
      {answer.status === "issue" && (
        <div className="space-y-2 rounded-lg bg-destructive/5 p-2">
          <Input value={answer.note} onChange={(e) => onChange({ note: e.target.value })} placeholder="What's wrong and where? e.g. Light out by room 114" className="h-9 text-sm bg-background" />
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }} />
            <Button size="sm" variant="secondary" className="h-8 cursor-pointer" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Spinner /> : <Camera className="w-4 h-4" />}{answer.photo ? "Photo added" : "Add photo"}
            </Button>
            <ToggleGroup type="single" size="sm" value={answer.order ?? ""} onValueChange={(v) => onChange({ order: v === "normal" || v === "urgent" ? v : null })}>
              <ToggleGroupItem value="normal" className="cursor-pointer px-2.5"><Wrench className="w-3.5 h-3.5" />Work order</ToggleGroupItem>
              <ToggleGroupItem value="urgent" className="cursor-pointer px-2.5 data-[state=on]:text-destructive">Urgent</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
      )}
    </div>
  );
}

/** The Monday/Friday walk, area by area. Built for a phone held in one hand. */
export default function WalkDialog({ locationId, walker: initialWalker, onClose }: {
  locationId: Id<"locations">; walker: Walker; onClose: () => void;
}) {
  const record = useMutation(api.walkthroughs.record);
  const getUploadUrl = useMutation(api.walkthroughs.generateUploadUrl);
  const [walker, setWalker] = useState<Walker>(initialWalker);
  const [date, setDate] = useState(todayLocal());
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const get = (key: string) => answers[key] ?? EMPTY;
  const set = (key: string, patch: Partial<Answer>) => setAnswers((a) => ({ ...a, [key]: { ...(a[key] ?? EMPTY), ...patch } }));
  const marked = WALK_ITEMS.filter((i) => get(i.key).status !== null);
  const issues = marked.filter((i) => get(i.key).status === "issue");
  const missingNote = issues.some((i) => !get(i.key).note.trim());
  const orders = issues.filter((i) => get(i.key).order).length;

  const markAreaOk = (areaKey: string) => {
    const area = WALK_AREAS.find((a) => a.key === areaKey);
    area?.items.forEach((i) => { if (get(i.key).status === null) set(i.key, { status: "ok" }); });
  };

  const addPhoto = async (key: string, file: File) => {
    setUploading(key);
    try {
      set(key, { photo: await uploadFile(getUploadUrl, file) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add the photo");
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await record({
        locationId, walker, walkDate: date, notes: notes.trim() || undefined,
        results: marked.map((i) => {
          const a = get(i.key);
          return {
            key: i.key, status: a.status ?? "ok", note: a.note.trim() || undefined,
            photoStorageId: a.photo ?? undefined, workOrder: a.order ?? undefined,
          };
        }),
      });
      toast.success(res.workOrders ? `Walkthrough saved · ${res.workOrders} work order${res.workOrders === 1 ? "" : "s"} created` : "Walkthrough saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the walkthrough"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Building walkthrough</DialogTitle>
          <DialogDescription>Walk each area and mark every item. Problems can go straight to a work order.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label>Walking as</Label>
              <ToggleGroup type="single" variant="outline" value={walker} onValueChange={(v) => (v === "ed" || v === "maintenance") && setWalker(v)}>
                <ToggleGroupItem value="maintenance" className="cursor-pointer px-3">{WALKER_LABELS.maintenance}</ToggleGroupItem>
                <ToggleGroupItem value="ed" className="cursor-pointer px-3">{WALKER_LABELS.ed}</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="space-y-1.5 w-40">
              <Label htmlFor="wt-date">Date</Label>
              <Input id="wt-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="sticky top-0 z-10 -mx-1 rounded-lg bg-background/95 px-1 py-2 backdrop-blur">
            <div className="flex items-center justify-between text-xs text-muted-foreground pb-1.5">
              <span>{marked.length} of {WALK_ITEMS.length} checked</span>
              <span className={cn(issues.length > 0 && "text-destructive font-medium")}>{issues.length} problem{issues.length === 1 ? "" : "s"}</span>
            </div>
            <Progress value={(marked.length / WALK_ITEMS.length) * 100} />
          </div>
          {WALK_AREAS.map((area) => (
            <section key={area.key} className="rounded-xl border overflow-hidden">
              <div className="flex items-center justify-between gap-2 bg-muted/50 px-3 py-2">
                <h3 className="font-medium text-sm">{area.label}</h3>
                <Button size="sm" variant="ghost" className="h-7 text-xs cursor-pointer" onClick={() => markAreaOk(area.key)}>Rest OK</Button>
              </div>
              <div className="divide-y">
                {area.items.map((item) => (
                  <ItemRow key={item.key} label={item.label} answer={get(item.key)} uploading={uploading === item.key}
                    onChange={(p) => set(item.key, p)} onPhoto={(f) => addPhoto(item.key, f)} />
                ))}
              </div>
            </section>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="wt-notes">Other notes</Label>
            <Textarea id="wt-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else you noticed" />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button disabled={marked.length === 0 || missingNote || busy || uploading !== null} onClick={save} className="cursor-pointer">
            {busy && <Spinner />}Save walkthrough{orders > 0 && ` + ${orders} work order${orders === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
