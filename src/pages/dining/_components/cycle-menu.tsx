import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Plus, Printer, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { CYCLE_WEEKS, MENU_RULE, cycleWeekOf } from "@/convex/diningLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { addDays } from "@/convex/timeClockLogic.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { printCycleMenu } from "../_lib/menu-print.ts";
import { runPdf } from "@/lib/pdf.ts";

type MenuMeal = "Breakfast" | "Lunch" | "Dinner";
type MenuItem = { name: string; type: "entree" | "side" | "dessert" };
const MEALS: MenuMeal[] = ["Breakfast", "Lunch", "Dinner"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The Sunday on or before a date. */
function sundayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -dow);
}

function ApprovalDialog({ defaultStart, onClose }: { defaultStart: string; onClose: () => void }) {
  const record = useMutation(api.menuCycle.recordApproval);
  const [cycleStart, setCycleStart] = useState(defaultStart);
  const [name, setName] = useState("");
  const [credential, setCredential] = useState("RD, CD");
  const [approvedOn, setApprovedOn] = useState(todayLocal());
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await record({ cycleStart: sundayOf(cycleStart), dietitianName: name, credential: credential.trim() || undefined, approvedOn, notes: notes.trim() || undefined });
      toast.success("Dietitian approval recorded");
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
          <DialogTitle>Record dietitian approval</DialogTitle>
          <DialogDescription>Print the cycle menu, have the certified dietitian sign it, then record it here and keep the signed copy.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ap-name">Dietitian</Label>
              <Input id="ap-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Maria Lopez" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-cred">Credentials</Label>
              <Input id="ap-cred" value={credential} onChange={(e) => setCredential(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-on">Date signed</Label>
              <Input id="ap-on" type="date" value={approvedOn} max={todayLocal()} onChange={(e) => setApprovedOn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-start">Week 1 starts</Label>
              <Input id="ap-start" type="date" value={cycleStart} onChange={(e) => setCycleStart(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Week 1 begins on the Sunday of the week you pick ({dateLabel(sundayOf(cycleStart || todayLocal()))}).</p>
          <div className="space-y-1.5">
            <Label htmlFor="ap-notes">Notes</Label>
            <Textarea id="ap-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add a low-sodium option on Week 2 Tuesday" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!name.trim() || !approvedOn || !cycleStart || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Save approval</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DayEditor({ day, items, meal, onMeal }: { day: number; items: MenuItem[]; meal: MenuMeal; onMeal: (m: MenuMeal) => void }) {
  const save = useMutation(api.menuCycle.saveDay);
  // Keyed by day+meal in the parent, so this starts fresh on each switch
  const [draft, setDraft] = useState<MenuItem[]>(items);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<MenuItem["type"]>("entree");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(items);
  const add = () => {
    if (!newName.trim()) return;
    setDraft((d) => [...d, { name: newName.trim(), type: newType }]);
    setNewName("");
  };
  const onSave = async () => {
    setBusy(true);
    try {
      await save({ day, meal, items: draft });
      toast.success("Menu saved. The dietitian will need to re-approve it.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3 flex-wrap">
          <CardTitle className="text-base flex-1">Week {cycleWeekOf(day)} · {DOW[day % 7]}</CardTitle>
          <Select value={meal} onValueChange={(v) => onMeal(v as MenuMeal)}>
            <SelectTrigger className="w-28 h-8 text-sm cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>{MEALS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {(["entree", "side", "dessert"] as const).map((type) => (
          <div key={type}>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-1.5">{type}s</p>
            <div className="space-y-1">
              {draft.filter((i) => i.type === type).map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="flex items-center gap-2 bg-muted/40 rounded px-2 py-1.5">
                  <p className="flex-1 text-sm">{item.name}</p>
                  <Button variant="ghost" size="icon" className="h-6 w-6 cursor-pointer" aria-label={`Remove ${item.name}`} onClick={() => setDraft((d) => d.filter((i) => i !== item))}>
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="flex gap-2 pt-3 border-t">
          <Input className="flex-1 h-8 text-sm" placeholder="Add an item..." value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Select value={newType} onValueChange={(v) => setNewType(v as MenuItem["type"])}>
            <SelectTrigger className="w-24 h-8 text-sm cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="entree">Entree</SelectItem>
              <SelectItem value="side">Side</SelectItem>
              <SelectItem value="dessert">Dessert</SelectItem>
            </SelectContent>
          </Select>
          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" onClick={add} aria-label="Add item"><Plus className="w-4 h-4" /></Button>
        </div>
        <Button size="sm" onClick={onSave} disabled={!dirty || busy} className="cursor-pointer">{busy && <Spinner />}Save menu</Button>
      </CardContent>
    </Card>
  );
}

/** The 3-week cycle menu with dietitian sign-off (R432-270-21). */
export default function CycleMenu() {
  const [today] = useState(todayLocal);
  const data = useQuery(api.menuCycle.getCycle, { today });
  const [week, setWeek] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [meal, setMeal] = useState<MenuMeal>("Dinner");
  const [approving, setApproving] = useState(false);

  if (data === undefined) return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (data === null) return null;
  const shownWeek = week ?? cycleWeekOf(data.todayIndex);
  const day = picked ?? data.todayIndex;
  const a = data.approval;

  return (
    <div className="space-y-4">
      <div className={cn("rounded-xl border p-4 flex flex-wrap items-start gap-3", data.stale ? "border-amber-400/60 bg-amber-50/60 dark:bg-amber-950/20" : "bg-card")}>
        {data.stale
          ? <AlertTriangle className="w-5 h-5 shrink-0 text-amber-700 dark:text-amber-400" />
          : <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" />}
        <div className="flex-1 min-w-48">
          <p className="font-medium text-sm">
            {!a ? "Not yet approved by a dietitian" : data.stale ? "Menu changed since the dietitian signed" : `Approved by ${a.dietitianName}${a.credential ? `, ${a.credential}` : ""}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {a ? `Signed ${dateLabel(a.approvedOn)} · ` : ""}{CYCLE_WEEKS}-week cycle, today is week {cycleWeekOf(data.todayIndex)} · {MENU_RULE}
          </p>
          {a?.notes && <p className="text-xs italic text-muted-foreground pt-1">{a.notes}</p>}
        </div>
        <Button size="sm" variant="ghost" onClick={() => runPdf(() => printCycleMenu(data.days, data.approval))} className="cursor-pointer"><Printer className="w-4 h-4" />Print for signature</Button>
        {data.canApprove && <Button size="sm" onClick={() => setApproving(true)} className="cursor-pointer">Record approval</Button>}
      </div>

      <div className="flex gap-1">
        {Array.from({ length: CYCLE_WEEKS }, (_, i) => i + 1).map((w) => (
          <Button key={w} size="sm" variant={shownWeek === w ? "default" : "ghost"} onClick={() => { setWeek(w); setPicked((w - 1) * 7 + (day % 7)); }} className="cursor-pointer">
            Week {w}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-4 md:grid-cols-7 gap-2">
        {data.days.slice((shownWeek - 1) * 7, shownWeek * 7).map((d) => {
          const entrees = d.meals.Dinner.filter((x) => x.type === "entree");
          return (
            <button
              key={d.day}
              onClick={() => setPicked(d.day)}
              className={cn(
                "border rounded-lg p-2 text-left text-xs transition-colors cursor-pointer",
                d.day === day ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/30",
              )}
            >
              <p className={cn("font-bold mb-1", d.day === data.todayIndex && "text-primary")}>{DOW[d.day % 7]}{d.day === data.todayIndex ? " · today" : ""}</p>
              {entrees.slice(0, 2).map((e) => <p key={e.name} className="text-muted-foreground leading-snug line-clamp-1">{e.name}</p>)}
              {entrees.length === 0 && <p className="text-muted-foreground italic">Empty</p>}
              {!d.custom && <p className="text-[10px] text-muted-foreground pt-0.5">default</p>}
            </button>
          );
        })}
      </div>

      <DayEditor key={`${day}-${meal}`} day={day} meal={meal} onMeal={setMeal} items={data.days[day].meals[meal]} />
      {approving && <ApprovalDialog defaultStart={data.approval?.cycleStart ?? sundayOf(today)} onClose={() => setApproving(false)} />}
    </div>
  );
}
