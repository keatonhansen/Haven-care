import { useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { format } from "date-fns";
import { Check, CheckCircle2, Undo2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { ROOM_TYPE_LABELS } from "@/convex/availabilityLogic.ts";
import { TURNOVER_STEPS, WATER_STEP } from "@/convex/turnoverLogic.ts";
import type { TurnoverStepKey } from "@/convex/turnoverLogic.ts";
import { WATER_MAX_F, WATER_MIN_F } from "@/convex/buildingLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { LEVEL_STYLE, displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export type TurnoverUnit = NonNullable<FunctionReturnType<typeof api.turnover.list>>["units"][number];

const stampText = (iso: string, by: string) => `${format(new Date(iso), "MMM d, h:mm a")} · ${by}`;

/** One apartment's make-ready checklist. */
export default function UnitChecklist({ unit }: { unit: TurnoverUnit }) {
  const complete = useMutation(api.turnover.completeStep);
  const undo = useMutation(api.turnover.undoStep);
  const [busy, setBusy] = useState<TurnoverStepKey | null>(null);
  const [temp, setTemp] = useState("");
  const [note, setNote] = useState<Partial<Record<TurnoverStepKey, string>>>({});
  const pct = Math.round((unit.done / unit.total) * 100);

  const check = async (step: TurnoverStepKey) => {
    const tempF = step === WATER_STEP ? Number(temp) : undefined;
    if (step === WATER_STEP && (!temp.trim() || !Number.isFinite(tempF))) return toast.error("Enter the hot water temperature at the tap");
    setBusy(step);
    try {
      const res = await complete({ roomId: unit.roomId, step, tempF, note: note[step]?.trim() || undefined });
      if (res.ready) toast.success(`Apt ${unit.roomNumber} is ready for move-in`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't check off that step"));
    } finally {
      setBusy(null);
    }
  };

  const uncheck = async (step: TurnoverStepKey) => {
    setBusy(step);
    try {
      await undo({ roomId: unit.roomId, step });
    } catch (err) {
      toast.error(errorText(err, "Couldn't undo that step"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border bg-card">
      <div className="p-4 space-y-2 border-b">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold flex-1 min-w-0">Apt {unit.roomNumber}</h2>
          {unit.ready ? (
            <Badge className={cn("gap-1", LEVEL_STYLE.ok)}><CheckCircle2 className="size-3.5" />Ready for move-in</Badge>
          ) : (
            <Badge variant="secondary" className="tabular-nums">{unit.done} of {unit.total} done</Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {[ROOM_TYPE_LABELS[unit.roomType], unit.wing, unit.turnoverSince && `In turnover since ${displayDate(unit.turnoverSince)}`, unit.readyOn && `Expected ready ${displayDate(unit.readyOn)}`].filter(Boolean).join(" · ")}
        </p>
        <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label={`Apt ${unit.roomNumber} make-ready progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn("h-full rounded-full transition-all", unit.ready ? "bg-emerald-500" : "bg-primary")} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <ol className="divide-y">
        {TURNOVER_STEPS.map((s, i) => {
          const done = unit.steps[s.key];
          const isWater = s.key === WATER_STEP;
          return (
            <li key={s.key} className={cn("flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-4 py-3", done && "bg-emerald-50/50 dark:bg-emerald-950/10")}>
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className={cn("mt-0.5 size-6 shrink-0 rounded-full border flex items-center justify-center text-xs font-semibold tabular-nums",
                  done ? "bg-emerald-700 border-emerald-500 text-white" : "text-muted-foreground")}>
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                <div className="min-w-0">
                  <p className={cn("text-sm font-medium", done && "text-muted-foreground")}>{s.label}</p>
                  <p className="text-xs text-muted-foreground text-pretty">
                    {done
                      ? [stampText(done.on, done.by), done.tempF !== undefined && `${done.tempF}°F`, done.note].filter(Boolean).join(" · ")
                      : s.hint}
                  </p>
                </div>
              </div>
              {done ? (
                done.canUndo && (
                  <Button size="sm" variant="ghost" disabled={busy === s.key} onClick={() => uncheck(s.key)} className="cursor-pointer self-end sm:self-auto">
                    {busy === s.key ? <Spinner /> : <Undo2 className="size-3.5" />}Undo
                  </Button>
                )
              ) : (
                <div className="flex items-center gap-2 pl-9 sm:pl-0">
                  {isWater && (
                    <Input aria-label="Hot water temperature in °F" inputMode="decimal" className="h-8 w-24" placeholder={`${WATER_MIN_F}-${WATER_MAX_F}°F`}
                      value={temp} onChange={(e) => setTemp(e.target.value)} />
                  )}
                  <Input aria-label={`Note for ${s.label}`} className="h-8 w-full sm:w-40" placeholder="Note (optional)" maxLength={500}
                    value={note[s.key] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [s.key]: e.target.value }))} />
                  <Button size="sm" variant="secondary" disabled={busy === s.key} onClick={() => check(s.key)} className="cursor-pointer shrink-0">
                    {busy === s.key ? <Spinner /> : <Check className="size-3.5" />}Done
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
