import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Coffee, LogIn, LogOut, Play } from "lucide-react";
import { motion } from "motion/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import {
  NEAR_OVERTIME_MINUTES, WEEKLY_OVERTIME_MINUTES, breakMinutes, formatMinutes, isOnBreak, lateMinutes, shiftWindow, workedMinutes,
} from "@/convex/timeClockLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { clockLabel, errorText, timeOf, tzOffset } from "../_lib/format.ts";
import { useNow } from "../_lib/use-now.ts";

type Props = {
  open: Doc<"time_punches"> | null;
  shifts: Doc<"staff_shifts">[];
  weekMinutes: number;
};

/** The big clock in/out control staff use at the start and end of every shift. */
export default function ClockCard({ open, shifts, weekMinutes }: Props) {
  const now = useNow();
  const clockIn = useMutation(api.timeClock.clockIn);
  const clockOut = useMutation(api.timeClock.clockOut);
  const startBreak = useMutation(api.timeClock.startBreak);
  const endBreak = useMutation(api.timeClock.endBreak);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (err) { toast.error(errorText(err, "Something went wrong. Try again.")); } finally { setBusy(null); }
  };

  const onBreak = open ? isOnBreak(open) : false;
  const worked = open ? workedMinutes(open, now) : 0;
  const onBreakFor = open && onBreak ? breakMinutes({ ...open, breaks: open.breaks.filter((b) => !b.endAt) }, now) : 0;
  const totalWeek = weekMinutes + worked;
  const offset = tzOffset();
  const upcoming = shifts
    .map((s) => ({ s, ...shiftWindow(s.date, s.startTime, s.endTime, offset) }))
    .find((w) => w.endMs > now);
  const lateNow = !open && upcoming ? lateMinutes(now, upcoming.startMs) : 0;

  return (
    <Card className="overflow-hidden py-0">
      <div className={cn(
        "px-6 py-8 text-center transition-colors",
        !open && "bg-muted/40",
        open && !onBreak && "bg-emerald-50 dark:bg-emerald-950/30",
        onBreak && "bg-amber-50 dark:bg-amber-950/30",
      )}>
        <p className="text-sm font-medium text-muted-foreground">
          {!open ? "You're clocked out" : onBreak ? "On break" : "On the clock"}
        </p>
        <motion.p
          key={open ? "on" : "off"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="text-5xl font-bold tabular-nums tracking-tight pt-2"
        >
          {open ? formatMinutes(worked) : new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
        </motion.p>
        <p className="text-sm text-muted-foreground pt-2 min-h-5">
          {open
            ? onBreak ? `Break started ${formatMinutes(onBreakFor)} ago` : `Clocked in at ${timeOf(open.clockInAt)}`
            : upcoming
              ? `Next shift ${clockLabel(upcoming.s.startTime)}–${clockLabel(upcoming.s.endTime)}${lateNow ? ` · ${lateNow}m late` : ""}`
              : "No shift on the schedule right now"}
        </p>
      </div>
      <CardContent className="p-4 space-y-3">
        {!open ? (
          <Button size="lg" className="w-full h-16 text-lg cursor-pointer" disabled={!!busy}
            onClick={() => run("in", async () => {
              const r = await clockIn({ tzOffsetMinutes: offset });
              toast.success(r.late ? `Clocked in, ${r.late} minutes late` : "Clocked in. Have a good shift!");
            })}>
            {busy === "in" ? <Spinner /> : <LogIn className="w-5 h-5" />}Clock in
          </Button>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {onBreak ? (
              <Button size="lg" variant="secondary" className="h-16 text-base cursor-pointer" disabled={!!busy}
                onClick={() => run("break", async () => { await endBreak({}); toast.success("Welcome back"); })}>
                {busy === "break" ? <Spinner /> : <Play className="w-5 h-5" />}End break
              </Button>
            ) : (
              <Button size="lg" variant="secondary" className="h-16 text-base cursor-pointer" disabled={!!busy}
                onClick={() => run("break", async () => { await startBreak({}); toast.success("Break started"); })}>
                {busy === "break" ? <Spinner /> : <Coffee className="w-5 h-5" />}Start break
              </Button>
            )}
            <Button size="lg" variant="destructive" className="h-16 text-base cursor-pointer" disabled={!!busy}
              onClick={() => run("out", async () => {
                const r = await clockOut({});
                toast.success(`Clocked out. ${formatMinutes(r.minutes)} worked.`);
              })}>
              {busy === "out" ? <Spinner /> : <LogOut className="w-5 h-5" />}Clock out
            </Button>
          </div>
        )}
        <div className={cn(
          "flex items-center justify-between rounded-lg px-3 py-2 text-sm",
          totalWeek >= WEEKLY_OVERTIME_MINUTES ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
            : totalWeek >= NEAR_OVERTIME_MINUTES ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
              : "bg-muted text-muted-foreground",
        )}>
          <span>This week</span>
          <span className="font-semibold tabular-nums">
            {formatMinutes(totalWeek)}
            {totalWeek >= WEEKLY_OVERTIME_MINUTES ? " · overtime" : totalWeek >= NEAR_OVERTIME_MINUTES ? " · near overtime" : ""}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
