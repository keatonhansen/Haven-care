import { useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle, BadgeCheck, CalendarClock, ClipboardList, Droplets, ListChecks, ThumbsDown, Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { pestLevel, transportLevel, withTaskStatus, worstLevel } from "@/convex/maintOverviewLogic.ts";
import type { Level } from "@/convex/maintOverviewLogic.ts";
import { WATER_MAX_F, WATER_MIN_F } from "@/convex/buildingLogic.ts";
import { statusText } from "@/convex/pmScheduleLogic.ts";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { LEVEL_DOT, LEVEL_TINT, surveyInput, whenText } from "../_lib/overview.ts";
import type { OverviewData } from "../_lib/overview.ts";

type Props = { data: OverviewData; today: string };

function Tile({ icon: Icon, label, value, sub, level, to, index }: { icon: LucideIcon; label: string; value: string | number; sub: string; level: Level; to: string; index: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04, duration: 0.25, ease: "easeOut" }}>
      <Link to={to} className="group block h-full rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md cursor-pointer">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className={cn("w-2 h-2 rounded-full shrink-0", LEVEL_DOT[level])} />
          <Icon className="w-3.5 h-3.5" />
          <span className="truncate">{label}</span>
        </div>
        <p className="mt-2 text-3xl font-bold tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground text-pretty">{sub}</p>
      </Link>
    </motion.div>
  );
}

function Panel({ title, to, linkLabel, children }: { title: string; to: string; linkLabel: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 space-y-3 min-w-0">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold flex-1">{title}</h2>
        <Link to={to} className="text-xs font-medium text-primary hover:underline cursor-pointer">{linkLabel}</Link>
      </div>
      {children}
    </section>
  );
}

const Quiet = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

export default function OverviewTab({ data, today }: Props) {
  const tasks = useMemo(() => withTaskStatus(surveyInput(data, today).tasks, today), [data, today]);
  const overdue = tasks.filter((t) => t.status.level === "overdue");
  const soon = tasks.filter((t) => t.status.level === "soon");
  const attention = [...overdue, ...soon].sort((a, b) => (a.status.daysLeft ?? 0) - (b.status.daysLeft ?? 0));
  const urgent = data.workOrders.filter((o) => o.priority === "urgent");
  const badWater = data.water.filter((w) => !w.inRange);
  // Licenses, inspections and training only, not the pest PM tasks the survey map also folds in
  const pest = pestLevel(data.providers, today);
  const transport = transportLevel(data.vehicles, data.trainings, today);
  const certLevel = worstLevel([pest.level, transport.level]);
  const certProblems = [...(pest.level === "green" ? [] : pest.problems.length ? pest.problems : [pest.detail]), ...transport.problems];
  const never = tasks.filter((t) => t.status.level === "never").length;

  const tiles = [
    { icon: Wrench, label: "Open work orders", value: data.workOrders.length, sub: urgent.length ? `${urgent.length} urgent` : "None urgent", level: (urgent.length ? "red" : data.workOrders.length ? "amber" : "green") as Level, to: "/work-orders" },
    { icon: CalendarClock, label: "PM tasks overdue", value: overdue.length, sub: `${soon.length} due soon${never ? `, ${never} not logged yet` : ""}`, level: (overdue.length ? "red" : soon.length ? "amber" : "green") as Level, to: "/maintenance-schedule" },
    { icon: Droplets, label: "Hot water out of range", value: badWater.length, sub: `Last 30 days, ${WATER_MIN_F}–${WATER_MAX_F} °F`, level: (badWater.length ? "amber" : "green") as Level, to: "/building-safety?tab=water" },
    { icon: ListChecks, label: "Units not ready", value: data.units.length, sub: data.units.length ? "In turnover" : "No units in turnover", level: (data.units.length ? "amber" : "green") as Level, to: "/turnover" },
    { icon: BadgeCheck, label: "Certifications", value: certProblems.length, sub: certProblems.length ? "Need attention" : "Licenses and training current", level: certLevel, to: "/pest-control" },
    { icon: ThumbsDown, label: "Poor vendor ratings", value: data.poorReviews.length, sub: "Last 30 days", level: (data.poorReviews.length ? "red" : "green") as Level, to: "/vendors" },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t, i) => <Tile key={t.label} {...t} index={i} />)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Open and safety work orders" to="/work-orders" linkLabel="All work orders">
          {data.workOrders.length === 0 ? <Quiet>No open work orders.</Quiet> : (
            <ul className="divide-y">
              {data.workOrders.slice(0, 8).map((o) => (
                <li key={o._id} className="py-2 flex items-start gap-2 text-sm">
                  {o.priority === "urgent" ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" /> : <ClipboardList className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{o.description}</p>
                    <p className="text-xs text-muted-foreground">{[o.where, o.status === "in_progress" ? "In progress" : "Open", o.dueDate && `Due ${displayDate(o.dueDate.slice(0, 10))}`].filter(Boolean).join(" · ")}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Overdue and due-soon PM tasks" to="/maintenance-schedule" linkLabel="PM Schedule">
          {attention.length === 0 ? <Quiet>Nothing overdue or due this week.</Quiet> : (
            <ul className="divide-y">
              {attention.slice(0, 8).map((t) => (
                <li key={t.key} className="py-2 flex items-start gap-2 text-sm">
                  <span className={cn("mt-1.5 w-2 h-2 rounded-full shrink-0", t.status.level === "overdue" ? LEVEL_DOT.red : LEVEL_DOT.amber)} />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 font-medium">{t.name}</p>
                    <p className="text-xs text-muted-foreground">{statusText(t.status)}</p>
                  </div>
                </li>
              ))}
              {attention.length > 8 && <li className="pt-2 text-xs text-muted-foreground">And {attention.length - 8} more</li>}
            </ul>
          )}
        </Panel>

        <Panel title="Hot water out of range" to="/building-safety?tab=water" linkLabel="Hot water log">
          {badWater.length === 0 ? <Quiet>All readings in the last 30 days were {WATER_MIN_F}–{WATER_MAX_F} °F.</Quiet> : (
            <ul className="space-y-2">
              {badWater.slice(0, 6).map((w) => (
                <li key={w.readingAt + w.area} className={cn("rounded-lg border px-3 py-2 text-sm", LEVEL_TINT.amber)}>
                  <p className="font-medium">{w.area}: {w.tempF} °F</p>
                  <p className="text-xs opacity-80">{whenText(w.readingAt)}{w.actionTaken ? ` · ${w.actionTaken}` : ""}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Units not ready" to="/turnover" linkLabel="Unit Turnover">
          {data.units.length === 0 ? <Quiet>No apartments are in turnover.</Quiet> : (
            <ul className="space-y-2.5">
              {data.units.slice(0, 8).map((u) => (
                <li key={u.roomId} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium flex-1">Apt {u.roomNumber}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{u.done}/{u.total} steps{u.readyOn ? ` · target ${displayDate(u.readyOn)}` : ""}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${(u.done / u.total) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Certification status" to="/pest-control" linkLabel="Pest Control">
          {certProblems.length === 0 ? <Quiet>Pest control licenses, vehicle inspections and driver training are current.</Quiet> : (
            <ul className="space-y-1.5 text-sm">
              {certProblems.map((p) => (
                <li key={p} className="flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" /><span className="text-pretty">{p}</span></li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Poor vendor ratings" to="/vendors" linkLabel="Vendors">
          {data.poorReviews.length === 0 ? <Quiet>No Poor ratings in the last 30 days.</Quiet> : (
            <ul className="space-y-2">
              {data.poorReviews.map((r) => (
                <li key={r._id} className={cn("rounded-lg border px-3 py-2 text-sm", LEVEL_TINT.red)}>
                  <p className="font-medium">{r.vendorName} <span className="font-normal opacity-80">· {displayDate(r.visitDate)}</span></p>
                  {r.notes && <p className="text-xs text-pretty opacity-90">{r.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
