import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Link } from "react-router-dom";
import {
  AlertCircle, Wrench, FileText, MessageSquare, ShieldAlert,
  UserCog, Calendar, CheckCircle2, ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";

type DigestItem = {
  label: string;
  value: number;
  icon: React.ElementType;
  color: string;
  bgColor: string;
  to: string;
  urgent: boolean;
};

export default function DailyDigest() {
  const digest = useQuery(api.smartAlerts.getDailyDigest, {});

  if (digest === undefined) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Daily Digest</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (digest === null) return null; // non-admin, hide

  const items: DigestItem[] = [
    {
      label: "Overdue Tasks",
      value: digest.overdueTasks,
      icon: AlertCircle,
      color: "text-red-700",
      bgColor: "bg-red-100 dark:bg-red-900/30",
      to: "/tasks",
      urgent: digest.overdueTasks > 0,
    },
    {
      label: "WO Overdue",
      value: digest.overdueWorkOrders,
      icon: Wrench,
      color: "text-orange-700",
      bgColor: "bg-orange-100 dark:bg-orange-900/30",
      to: "/work-orders",
      urgent: digest.overdueWorkOrders > 0,
    },
    {
      label: "Pending E-Signs",
      value: digest.pendingSigns,
      icon: FileText,
      color: "text-yellow-700",
      bgColor: "bg-yellow-100 dark:bg-yellow-900/30",
      to: "/sign",
      urgent: digest.pendingSigns > 0,
    },
    {
      label: "Family Msgs",
      value: digest.unreadFamilyMessages,
      icon: MessageSquare,
      color: "text-blue-600",
      bgColor: "bg-blue-100 dark:bg-blue-900/30",
      to: "/family-messaging",
      urgent: digest.unreadFamilyMessages > 0,
    },
    {
      label: "Incidents Today",
      value: digest.todayIncidents,
      icon: ShieldAlert,
      color: "text-red-700",
      bgColor: "bg-red-100 dark:bg-red-900/30",
      to: "/incidents",
      urgent: digest.todayIncidents > 0,
    },
    {
      label: "Time-Off Pending",
      value: digest.pendingTimeOff,
      icon: UserCog,
      color: "text-violet-600",
      bgColor: "bg-violet-100 dark:bg-violet-900/30",
      to: "/hr",
      urgent: digest.pendingTimeOff > 0,
    },
    {
      label: "Move-Ins (7d)",
      value: digest.upcomingMoveIns7,
      icon: Calendar,
      color: "text-green-700",
      bgColor: "bg-green-100 dark:bg-green-900/30",
      to: "/move-in-workflow",
      urgent: false,
    },
    {
      label: "Move-In Tomorrow",
      value: digest.upcomingMoveIns1,
      icon: Calendar,
      color: "text-green-700",
      bgColor: "bg-green-100 dark:bg-green-900/30",
      to: "/move-in-workflow",
      urgent: digest.upcomingMoveIns1 > 0,
    },
  ];

  const allClear = items.every((i) => !i.urgent);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">Daily Digest</CardTitle>
          <Link
            to="/notifications"
            className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
          >
            View all <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {allClear ? (
          <div className="flex items-center gap-2 py-2 text-sm text-green-700">
            <CheckCircle2 className="w-4 h-4" />
            <span>All clear — no items need attention.</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {items.map(({ label, value, icon: Icon, color, bgColor, to, urgent }) => (
              <Link
                key={label}
                to={to}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 transition-colors hover:opacity-80 cursor-pointer",
                  urgent ? bgColor : "bg-muted/40"
                )}
              >
                <Icon className={cn("w-4 h-4 shrink-0", urgent ? color : "text-muted-foreground")} />
                <div className="min-w-0">
                  <p className={cn("text-lg font-bold leading-none", urgent ? color : "text-muted-foreground")}>
                    {value}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">{label}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
