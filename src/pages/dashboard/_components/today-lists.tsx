import type { ElementType, ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { Activity, CalendarDays, ChevronRight, Wrench } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { UNRESOLVED } from "@/convex/incidentLogic.ts";
import type { DashboardSummary } from "@/convex/dashboard.ts";
import { SeverityBadge } from "@/pages/incidents/_components/incident-badges.tsx";
import { EmptyLine } from "./compact-stat.tsx";

type ListCardProps = {
  title: string;
  icon: ElementType;
  to: string;
  linkLabel: string;
  badge?: ReactNode;
  children: ReactNode;
};

function ListCard({ title, icon: Icon, to, linkLabel, badge, children }: ListCardProps) {
  return (
    <Card className="gap-2 py-0">
      <CardHeader className="pt-4 px-4 pb-0">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold flex flex-wrap items-center gap-2">
            <Icon className="w-4 h-4 text-muted-foreground" aria-hidden />
            {title}
            {badge}
          </CardTitle>
          <Link
            to={to}
            className="flex min-h-11 md:min-h-0 shrink-0 items-center gap-0.5 text-xs text-muted-foreground hover:text-primary transition-colors cursor-pointer"
          >
            {linkLabel} <ChevronRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="px-2 pb-2 space-y-0.5">{children}</CardContent>
    </Card>
  );
}

const ROW = "w-full min-h-11 text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-muted/60 transition-colors cursor-pointer";

type Props = {
  summary: DashboardSummary;
  apptLabels: Record<string, string>;
  apptColors: Record<string, string>;
  woLabels: Record<string, string>;
  incidentLabels: Record<string, string>;
  incidents: { open: number; underReview: number };
  showWorkOrders: boolean;
  showIncidents: boolean;
};

/**
 * Today's schedule, open work orders and open incidents. A list with nothing in it collapses
 * to one slim line, and the ones with items share the row.
 */
export default function TodayLists({ summary, apptLabels, apptColors, woLabels, incidentLabels, incidents, showWorkOrders, showIncidents }: Props) {
  const navigate = useNavigate();
  const unresolved = incidents.open + incidents.underReview;

  const sections = [
    {
      key: "schedule",
      show: true,
      empty: summary.appointmentsToday.length === 0,
      line: <EmptyLine title="Today's Schedule" message="Nothing scheduled today" icon={CalendarDays} to="/calendar" action="Calendar" />,
      card: (
        <ListCard title="Today's Schedule" icon={CalendarDays} to="/calendar" linkLabel="Calendar">
          {summary.appointmentsToday.map((a) => {
            const at = new Date(a.startTime);
            return (
              <button key={a.id} type="button" onClick={() => navigate("/calendar")} className={ROW}>
                <div className="text-center shrink-0 min-w-[40px]">
                  <p className="text-xs font-bold leading-none">{format(at, "h:mm")}</p>
                  <p className="text-[11px] text-muted-foreground">{format(at, "a")}</p>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium leading-snug truncate">{a.title}</p>
                  {a.leadName && <p className="text-xs text-muted-foreground truncate">{a.leadName}</p>}
                </div>
                <span className={cn("text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0", apptColors[a.type])}>
                  {apptLabels[a.type]}
                </span>
              </button>
            );
          })}
          {summary.toursToday > 0 && (
            <p className="pt-1 border-t text-xs text-muted-foreground text-center">
              {plural(summary.toursToday, "tour")} scheduled today
            </p>
          )}
        </ListCard>
      ),
    },
    {
      key: "workOrders",
      show: showWorkOrders,
      empty: summary.recentWorkOrders.length === 0,
      line: <EmptyLine title="Open Work Orders" message="No open work orders" icon={Wrench} to="/work-orders" action="All" />,
      card: (
        <ListCard
          title="Open Work Orders"
          icon={Wrench}
          to="/work-orders"
          linkLabel="All"
          badge={summary.urgentWorkOrders > 0 && <StatusBadge tone="critical">{summary.urgentWorkOrders} urgent</StatusBadge>}
        >
          {summary.recentWorkOrders.map((w) => (
            <button key={w.id} type="button" onClick={() => navigate("/work-orders")} className={ROW}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-medium">{woLabels[w.orderType] ?? w.orderType}</p>
                  {w.priority === "urgent" && <StatusBadge tone="critical">Urgent</StatusBadge>}
                </div>
                <p className="text-xs text-muted-foreground truncate">{w.residentName ?? w.description.slice(0, 50)}</p>
              </div>
              <StatusBadge tone={w.status === "open" ? "warning" : "info"}>
                {w.status === "in_progress" ? "In Progress" : "Open"}
              </StatusBadge>
            </button>
          ))}
        </ListCard>
      ),
    },
    {
      key: "incidents",
      show: showIncidents,
      empty: summary.recentIncidents.length === 0,
      line: <EmptyLine title="Open Incidents" message="No open incidents" icon={Activity} to="/incidents" action="All" />,
      card: (
        <ListCard
          title="Open Incidents"
          icon={Activity}
          to={`/incidents?status=${UNRESOLVED}`}
          linkLabel="All"
          badge={unresolved > 0 && (
            <StatusBadge tone={incidents.open > 0 ? "critical" : "warning"}>
              {incidents.open} open · {incidents.underReview} in review
            </StatusBadge>
          )}
        >
          {summary.recentIncidents.map((inc) => (
            <button key={inc.id} type="button" onClick={() => navigate(`/incidents?status=${UNRESOLVED}`)} className={ROW}>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{incidentLabels[inc.incidentType] ?? inc.incidentType}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {inc.residentName ?? "Facility"} · {inc.incidentDate}
                </p>
              </div>
              <SeverityBadge severity={inc.severity} />
            </button>
          ))}
        </ListCard>
      ),
    },
  ].filter((s) => s.show);

  const full = sections.filter((s) => !s.empty);
  const empty = sections.filter((s) => s.empty);
  return (
    <div className="space-y-2">
      {full.length > 0 && (
        <div className={cn("grid grid-cols-1 gap-4 md:gap-5", full.length === 2 && "lg:grid-cols-2", full.length >= 3 && "lg:grid-cols-3")}>
          {full.map((s) => <div key={s.key} className="contents">{s.card}</div>)}
        </div>
      )}
      {empty.length > 0 && (
        <div className={cn("grid grid-cols-1 gap-2", empty.length >= 2 && "md:grid-cols-2", empty.length >= 3 && "xl:grid-cols-3")}>
          {empty.map((s) => <div key={s.key} className="contents">{s.line}</div>)}
        </div>
      )}
    </div>
  );
}
