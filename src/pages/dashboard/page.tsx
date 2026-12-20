import { useQuery } from "convex/react";
import SurveyReadinessWidget from "@/components/survey-readiness/survey-readiness-widget.tsx";
import { useState } from "react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card.tsx";
import { cn } from "@/lib/utils.ts";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import {
  Users,
  TrendingUp,
  BedDouble,
  Wrench,
  AlertTriangle,
  CheckSquare,
  MessageSquare,
  UtensilsCrossed,
  FileText,
  Activity,
  Heart,
  ChevronRight,
  Clock,
  ArrowRight,
  Plus,
} from "lucide-react";
import DailyDigest from "@/components/daily-digest.tsx";
import ScanAlerts from "@/components/scan/scan-alerts.tsx";
import WalkthroughReminder from "@/components/walkthrough-reminder.tsx";
import ActingAdminBanner from "@/components/acting-admin-banner.tsx";
import PolicyReminder from "@/components/policy-reminder.tsx";
import { INCIDENT_TYPE_LABELS as SHARED_INCIDENT_LABELS } from "@/convex/incidentTypes.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { OUTSIDE_VISIT_LABELS } from "@/convex/outsideVisitLogic.ts";
import { VISIT_TYPE_COLORS } from "@/lib/outside-visits.ts";
import { useNavAccess } from "@/pages/_lib/use-nav-access.ts";
import { navItemFor } from "@/pages/_lib/nav-items.ts";
import { useNavFavorites } from "@/hooks/use-nav-favorites.ts";
import Shortcuts from "./_components/shortcuts.tsx";
import MedPassCard from "./_components/med-pass-card.tsx";
import { CompactStat } from "./_components/compact-stat.tsx";
import TodayLists from "./_components/today-lists.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";
import { partitionCards } from "./_lib/card-layout.ts";
import { STATUS_TONES } from "@/lib/status-tones.ts";
import { minutesIntoDay, summarizePass } from "@/convex/medPassLogic.ts";
import { EMPTY_INCIDENT_COUNTS, UNRESOLVED } from "@/convex/incidentLogic.ts";
import { localDay } from "@/lib/med-safety.ts";
import { plural } from "@/lib/plural.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";
import { Button } from "@/components/ui/button.tsx";
import { useQuickAssign } from "@/components/quick-assign/quick-assign-context.ts";
import {
  ALERT_PATH,
  CARD_PATH,
  homeFor,
  shortcutItems,
  type AlertKey,
  type CardKey,
} from "./_lib/role-home.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const APPT_TYPE_LABELS: Record<string, string> = {
  ...OUTSIDE_VISIT_LABELS,
  tour: "Tour",
  assessment: "Assessment",
  move_in: "Move-In",
  family_meeting: "Family Mtg",
  other: "Other",
};

const APPT_TYPE_COLORS: Record<string, string> = {
  ...VISIT_TYPE_COLORS,
  tour: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
  assessment:
    "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  move_in:
    "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  family_meeting:
    "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
  other: "bg-muted text-muted-foreground",
};

const INCIDENT_TYPE_LABELS: Record<string, string> = {
  ...SHARED_INCIDENT_LABELS,
  medication_error: "Med Error",
  resident_altercation: "Altercation",
  abuse_neglect: "Abuse / Neglect",
};

const WO_TYPE_LABELS: Record<string, string> = {
  laundry: "Laundry",
  phone_mount: "Phone Mount",
  tv_mount: "TV Mount",
  general: "General",
  plumbing: "Plumbing",
  electrical: "Electrical",
  hvac: "HVAC",
  housekeeping: "Housekeeping",
};

const ACTIVITY_ICONS: Record<string, React.ElementType> = {
  lead: Users,
  dining: UtensilsCrossed,
  work_order: Wrench,
  incident: AlertTriangle,
};

const ACTIVITY_COLORS: Record<string, string> = {
  lead: "bg-sky-100 text-sky-900",
  dining: "bg-teal-100 text-teal-900",
  work_order: "bg-stone-200 text-stone-800",
  incident: "bg-slate-100 text-slate-700",
};

function timeAgo(ts: number) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return format(new Date(ts), "MMM d");
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  to,
  alert = false,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  to: string;
  /** Red outline and number: only for something that needs action now */
  alert?: boolean;
}) {
  return (
    <Link to={to} className="block group">
      <Card
        className={cn(
          "transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer",
          alert && STATUS_TONES.critical.border,
        )}
      >
        <CardContent className="pt-5 pb-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground font-medium leading-snug">
                {label}
              </p>
              <p
                className={cn(
                  "text-3xl font-bold mt-0.5 tabular-nums",
                  alert && Number(value) > 0 && STATUS_TONES.critical.text,
                )}
              >
                {value}
              </p>
              {sub && (
                <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
              )}
            </div>
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-muted">
              <Icon className="w-4.5 h-4.5 text-foreground" />
            </div>
          </div>
          <div className="mt-3 flex items-center text-xs text-muted-foreground group-hover:text-primary transition-colors">
            <span>View details</span>
            <ArrowRight className="w-3 h-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

// ─── Section Header ───────────────────────────────────────────────────────────

function SectionHeader({
  title,
  to,
  count,
}: {
  title: string;
  to: string;
  count?: number;
}) {
  return (
    <div className="flex items-center justify-between mb-3">
      <h2 className="text-sm font-semibold text-foreground tracking-tight">
        {title}
      </h2>
      <Link
        to={to}
        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
      >
        {count != null && <span>{count}</span>}
        <ChevronRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}

// ─── Occupancy Bar ────────────────────────────────────────────────────────────

function OccupancyCard({
  rate,
  residents,
  rooms,
}: {
  rate: number;
  residents: number;
  rooms: number;
}) {
  // Healthy occupancy is the normal state, so it stays neutral; only a low rate gets a status colour
  const tone = rate >= 90 ? null : rate >= 70 ? STATUS_TONES.warning : STATUS_TONES.critical;
  const color = tone?.dot ?? "bg-primary";
  const textColor = tone?.text ?? "text-foreground";
  return (
    <Link to="/census" className="block group">
      <Card className="transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer">
        <CardContent className="pt-5 pb-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground font-medium">
                Occupancy
              </p>
              <div className="flex flex-wrap items-end gap-x-2 mt-0.5">
                <span
                  className={cn("text-3xl font-bold tabular-nums", textColor)}
                >
                  {rate}%
                </span>
                <span className="text-sm text-muted-foreground mb-0.5 whitespace-nowrap">
                  {residents}/{rooms} rooms
                </span>
              </div>
              <div className="mt-2.5 w-full bg-muted rounded-full h-2 overflow-hidden">
                <div
                  className={cn("h-2 rounded-full transition-all", color)}
                  style={{ width: `${rate}%` }}
                />
              </div>
            </div>
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-primary/10">
              <BedDouble className="w-4.5 h-4.5 text-primary" />
            </div>
          </div>
          <div className="mt-3 flex items-center text-xs text-muted-foreground group-hover:text-primary transition-colors">
            <span>View census</span>
            <ArrowRight className="w-3 h-3 ml-1 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export default function Dashboard() {
  const navigate = useNavigate();
  const quickAssign = useQuickAssign();
  const { me: currentUser, filterId } = useHomeCommunity();
  // Re-render every minute so "due now" and "overdue" follow the clock
  const now = new Date(useNow(60_000));
  const today = localDay(now);
  const [tzOffsetMinutes] = useState(() => new Date().getTimezoneOffset());
  // Wait for the profile so corporate users don't briefly load every community first
  const summary = useQuery(
    api.dashboard.getSummary,
    currentUser === undefined ? "skip" : { locationId: filterId, today, tzOffsetMinutes },
  );
  const activity = useQuery(api.dashboard.getRecentActivity, { limit: 10 });
  const locations = useQuery(api.locations.list, filterId ? {} : "skip");
  const communityName =
    locations?.find((l) => l._id === filterId)?.name ?? "The Abbington";

  const todayFormatted = format(now, "EEEE, MMMM d");
  const { canOpen } = useNavAccess();
  const favorites = useNavFavorites();
  const home = homeFor(currentUser?.role);
  const pageOpen = (path: string) => {
    const item = navItemFor(path);
    return !item || canOpen(item);
  };
  // Same query and definition as the Incidents page summary, so the numbers always match
  const incidentCounts = useQuery(
    api.incidents.statusCounts,
    currentUser && pageOpen("/incidents") ? { locationId: filterId } : "skip",
  );
  const starredItems = shortcutItems(favorites.paths, canOpen);
  const hasStarred = starredItems.length > 0;
  const shortcuts = hasStarred
    ? starredItems
    : shortcutItems(home.shortcuts, canOpen);
  const cardKeys = home.cards.filter((k) => pageOpen(CARD_PATH[k]));

  if (summary === undefined || activity === undefined) {
    return (
      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  const incidents = incidentCounts ?? EMPTY_INCIDENT_COUNTS;
  const unresolvedIncidents = incidents.open + incidents.underReview;
  const medPass = summarizePass(summary.medPass, minutesIntoDay(today, today, now));

  // Each alert opens its page already filtered to exactly the records it counts
  const alertParts: Record<AlertKey, { text: string; to: string } | false> = {
    incidents: unresolvedIncidents > 0 && {
      text: `${plural(unresolvedIncidents, "unresolved incident")} (${incidents.open} open, ${incidents.underReview} under review)`,
      to: `/incidents?status=${UNRESOLVED}`,
    },
    workOrders: summary.urgentWorkOrders > 0 && {
      text: plural(summary.urgentWorkOrders, "urgent work order"),
      to: "/work-orders",
    },
    tasks: summary.overdueTasks > 0 && {
      text: plural(summary.overdueTasks, "overdue task"),
      to: "/tasks",
    },
  };
  const alerts = home.alerts.flatMap((k) => {
    const part = alertParts[k];
    return part && pageOpen(ALERT_PATH[k]) ? [{ key: k, ...part }] : [];
  });

  const unread = summary.unreadMessages + summary.unreadFamilyMessages;
  // One description per count card: drawn as a full tile, or as a slim row when it is 0
  const countCards: Partial<Record<CardKey, { label: string; value: number; sub: string; icon: React.ElementType; to: string; alert?: boolean }>> = {
    leads: { label: "Active Leads", value: summary.activeLeads, sub: "In pipeline", icon: TrendingUp, to: "/pipeline" },
    dining: { label: "Pending Dining", value: summary.pendingDiningOrders, sub: "Tray orders", icon: UtensilsCrossed, to: "/dining" },
    workOrders: {
      label: "Open Work Orders",
      value: summary.openWorkOrders,
      sub: summary.urgentWorkOrders > 0 ? `${summary.urgentWorkOrders} urgent` : "Maintenance queue",
      icon: Wrench,
      to: "/work-orders",
      alert: summary.urgentWorkOrders > 0,
    },
    tasks: {
      label: "Active Tasks",
      value: summary.activeTasks,
      sub: summary.overdueTasks > 0 ? `${summary.overdueTasks} overdue` : "To-do & in progress",
      icon: CheckSquare,
      to: "/tasks",
      alert: summary.overdueTasks > 0,
    },
    messages: {
      label: "Unread Messages",
      value: unread,
      sub: summary.unreadFamilyMessages > 0 ? `${summary.unreadFamilyMessages} from families` : "Staff messages",
      icon: MessageSquare,
      to: "/messages",
    },
    incidents: {
      label: "Open Incidents",
      value: unresolvedIncidents,
      sub: unresolvedIncidents > 0 ? `${incidents.open} open · ${incidents.underReview} under review` : "Nothing to review",
      icon: Activity,
      to: `/incidents?status=${UNRESOLVED}`,
      alert: incidents.open > 0,
    },
    signatures: { label: "Pending Signatures", value: summary.pendingDocSignatures, sub: "Docs awaiting sign", icon: FileText, to: "/documents" },
  };
  const { full: fullCards, quiet: quietCards } = partitionCards(
    cardKeys,
    Object.fromEntries(Object.entries(countCards).map(([k, c]) => [k, c.value])),
  );
  const renderFull = (k: CardKey): React.ReactNode => {
    if (k === "occupancy") {
      return <OccupancyCard rate={summary.occupancyRate} residents={summary.currentResidents} rooms={summary.totalRooms} />;
    }
    if (k === "meds") return <MedPassCard pass={medPass} />;
    const c = countCards[k];
    return c ? <StatCard {...c} /> : null;
  };

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">
            {currentUser?.name
              ? `Good day, ${currentUser.name.split(" ")[0]}`
              : "Command Center"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            {todayFormatted} · {communityName}
          </p>
        </div>
        <Button onClick={quickAssign.open} className="cursor-pointer max-md:h-11">
          <Plus className="size-4" />Quick Assign
        </Button>
        {alerts.length > 0 && (
          <StatusBanner tone="critical" className="w-full">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {alerts.map((a, i) => (
                <span key={a.key} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden>·</span>}
                  <Link to={a.to} className="inline-flex min-h-11 md:min-h-0 items-center font-semibold underline-offset-2 hover:underline cursor-pointer">
                    {a.text}
                  </Link>
                </span>
              ))}
            </span>
          </StatusBanner>
        )}
      </div>

      {/* Scans and faxes that matched a missing or awaited document */}
      <ScanAlerts locationId={filterId} compact />

      {/* Monday/Friday building walk still due */}
      <ActingAdminBanner locationId={filterId} />
      <PolicyReminder />
      <WalkthroughReminder locationId={filterId} />

      {/* Daily Digest — admin only, powered by smart alerts */}
      <DailyDigest />

      {/* Shortcuts: starred pages first, else the role's suggestions */}
      <Shortcuts items={shortcuts} starred={hasStarred} />

      {/* KPI grid, ordered for this person's role */}
      {fullCards.length > 0 && (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
          {fullCards.map((k) => (
            <div key={k} className="contents">
              {renderFull(k)}
            </div>
          ))}
        </div>
      )}
      {/* Areas at zero: one slim line each instead of a big tile */}
      {quietCards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
          {quietCards.map((k) => {
            const c = countCards[k];
            return c ? <CompactStat key={k} label={c.label} value={c.value} sub={c.sub} icon={c.icon} to={c.to} /> : null;
          })}
        </div>
      )}

      {/* Utah R432-270 due dates, for people who can work the compliance checklist */}
      {pageOpen("/compliance") && <SurveyReadinessWidget locationId={filterId} compact />}

      {/* Today's schedule, work orders and incidents; empty ones shrink to a single line */}
      <TodayLists
        summary={summary}
        apptLabels={APPT_TYPE_LABELS}
        apptColors={APPT_TYPE_COLORS}
        woLabels={WO_TYPE_LABELS}
        incidentLabels={INCIDENT_TYPE_LABELS}
        incidents={incidents}
        showWorkOrders={pageOpen("/work-orders")}
        showIncidents={pageOpen("/incidents")}
      />

      {/* Bottom row: Pipeline summary + Recent activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
        {/* Pipeline summary */}
        {pageOpen("/pipeline") && (
          <Card>
            <CardHeader className="pb-2 pt-4 px-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-muted-foreground" />
                  Pipeline Summary
                </CardTitle>
                <Link
                  to="/pipeline"
                  className="text-xs text-muted-foreground hover:text-primary flex items-center gap-0.5 transition-colors"
                >
                  Full pipeline <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      label: "Inquiry",
                      color: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
                      stage: "inquiry",
                    },
                    {
                      label: "Tour",
                      color:
                        "bg-purple-500/15 text-purple-700 dark:text-purple-300",
                      stage: "tour",
                    },
                    {
                      label: "Application",
                      color:
                        "bg-orange-500/15 text-orange-800 dark:text-orange-300",
                      stage: "application",
                    },
                    {
                      label: "Approved",
                      color:
                        "bg-green-500/15 text-green-800 dark:text-green-300",
                      stage: "approved",
                    },
                    {
                      label: "Moved In",
                      color: "bg-teal-500/15 text-teal-800 dark:text-teal-300",
                      stage: "moved_in",
                    },
                    {
                      label: "Moved Out",
                      color: "bg-muted text-muted-foreground",
                      stage: "moved_out",
                    },
                  ] as const
                ).map(({ label, color, stage }) => {
                  const count = summary.stageCounts[stage];
                  return (
                    <button
                      key={stage}
                      onClick={() => navigate("/pipeline")}
                      className="min-h-11 text-center p-2.5 rounded-lg border hover:border-primary/50 hover:bg-muted/30 transition-colors cursor-pointer"
                    >
                      <p className="text-xl font-bold tabular-nums">{count}</p>
                      <span
                        className={cn(
                          "inline-block mt-1 text-[10px] font-semibold px-1.5 py-0.5 rounded",
                          color,
                        )}
                      >
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 pt-3 border-t grid grid-cols-2 gap-2">
                <Link
                  to="/pipeline"
                  className="flex min-h-11 items-center gap-2 p-2 rounded-lg hover:bg-muted/40 transition-colors group"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                  <span className="text-xs text-muted-foreground group-hover:text-primary transition-colors">
                    {plural(summary.activeLeads, "active lead")}
                  </span>
                </Link>
                <Link
                  to="/family-messaging"
                  className="flex min-h-11 items-center gap-2 p-2 rounded-lg hover:bg-muted/40 transition-colors group"
                >
                  <Heart className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                  <span className="text-xs text-muted-foreground group-hover:text-primary transition-colors">
                    {plural(summary.unreadFamilyMessages, "family msg")}
                  </span>
                </Link>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Recent activity feed */}
        <Card>
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-muted-foreground" />
              Recent Activity
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {activity.length === 0 ? (
              <div className="text-center py-8">
                <Activity className="w-8 h-8 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">
                  No recent activity
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {activity.map((item, i) => {
                  const Icon = ACTIVITY_ICONS[item.type] ?? Activity;
                  return (
                    <Link
                      key={i}
                      to={item.path}
                      className="flex min-h-11 items-center gap-2.5 p-2 rounded-lg hover:bg-muted/40 transition-colors group"
                    >
                      <div
                        className={cn(
                          "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                          ACTIVITY_COLORS[item.type] ?? "bg-muted",
                        )}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate group-hover:text-primary transition-colors">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {item.sub}
                        </p>
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
                        {timeAgo(item.ts)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
