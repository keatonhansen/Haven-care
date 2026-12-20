import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import {
  Bell, CheckCheck, Wrench, Shirt, AlertCircle, FileText,
  Calendar, ClipboardCheck, MessageSquare, ShieldAlert, Clock, UserCog, HeartPulse, Scale, FlaskConical,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card.tsx";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import DeviceSetupCard from "@/components/offline/device-setup-card.tsx";

const TYPE_META: Record<string, { icon: React.ElementType; label: string; color: string }> = {
  work_order:             { icon: Wrench,          label: "Work Order",        color: "text-orange-700" },
  work_order_overdue:     { icon: Wrench,          label: "WO Overdue",        color: "text-red-700" },
  laundry:                { icon: Shirt,           label: "Laundry",           color: "text-purple-600" },
  service_request:        { icon: Bell,            label: "Service",           color: "text-blue-600" },
  move_in:                { icon: Calendar,        label: "Move-In",           color: "text-green-700" },
  move_in_upcoming:       { icon: Calendar,        label: "Move-In",           color: "text-green-700" },
  task_overdue:           { icon: AlertCircle,     label: "Overdue Task",      color: "text-red-700" },
  esign_pending:          { icon: FileText,        label: "E-Sign",            color: "text-yellow-700" },
  documents_incomplete:   { icon: ClipboardCheck,  label: "Documents",         color: "text-rose-700" },
  family_message_unread:  { icon: MessageSquare,   label: "Family Msg",        color: "text-blue-600" },
  incident_filed:         { icon: ShieldAlert,     label: "Incident",          color: "text-red-700" },
  time_off_pending:       { icon: UserCog,         label: "Time Off",          color: "text-violet-600" },
  care_plan_review_due:   { icon: HeartPulse,      label: "Care Plan Review",  color: "text-blue-600" },
  weight_loss:            { icon: Scale,           label: "Weight Loss",       color: "text-red-700" },
  review_overdue:         { icon: ClipboardCheck,  label: "Review Overdue",    color: "text-amber-700" },
  scan_arrived:           { icon: FileText,        label: "Document Arrived",  color: "text-amber-700" },
  lab_abnormal:           { icon: FlaskConical,    label: "Abnormal Lab",      color: "text-red-700" },
};

function getTypeMeta(type: string) {
  return TYPE_META[type] ?? { icon: Bell, label: "Alert", color: "text-muted-foreground" };
}

function cleanBody(body: string) {
  return body.replace(/^\[\d{4}-\d{2}-\d{2}\]\S+\s/, "");
}

// Alert preference definitions
const ALERT_PREFS = [
  { key: "overdueTaskAlerts",       label: "Overdue Tasks",              desc: "Tasks past their due date" },
  { key: "moveInAlerts",            label: "Upcoming Move-Ins",          desc: "7-day and 1-day reminders" },
  { key: "eSignAlerts",             label: "Pending E-Signs",            desc: "Requests awaiting signature for 7+ days" },
  { key: "documentAlerts",          label: "Incomplete Documents",       desc: "Residents missing required docs" },
  { key: "workOrderOverdueAlerts",  label: "Work Order Overdue",         desc: "Work orders past their due date" },
  { key: "familyMessageAlerts",     label: "Family Messages Unread",     desc: "Family messages unread for 24+ hours" },
  { key: "incidentAlerts",          label: "Incident Reports Filed",     desc: "New incidents filed today" },
  { key: "timeOffAlerts",           label: "Time-Off Requests",          desc: "Staff time-off pending 48+ hours" },
  { key: "medPassAlerts",           label: "Med Pass Alerts",            desc: "Medication pass notifications" },
  { key: "carePlanReviewAlerts",    label: "Care Plan Reviews",          desc: "Care plans due for review" },
  { key: "clinicalReviewAlerts",    label: "Weight Loss & Reassessments", desc: "Significant weight loss, overdue reassessments and service plans" },
];

function NotificationsPageInner() {
  const notifications = useQuery(api.notifications.listForCurrentUser, { limit: 100 });
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const prefs = useQuery(api.smartAlerts.getAlertPreferences);
  const savePrefs = useMutation(api.smartAlerts.saveAlertPreferences);
  const stats = useQuery(api.smartAlerts.getPublicAlertStats);

  const [tab, setTab] = useState("all");
  const [saving, setSaving] = useState(false);

  const ALERT_TYPES = ["task_overdue", "esign_pending", "documents_incomplete", "move_in_upcoming", "work_order_overdue", "family_message_unread", "incident_filed", "time_off_pending", "care_plan_review_due", "weight_loss", "review_overdue", "scan_arrived"];

  const filtered = notifications?.filter((n) => {
    if (tab === "unread") return !n.readAt;
    if (tab === "alerts") return ALERT_TYPES.includes(n.type);
    return true;
  }) ?? [];

  const unreadCount = notifications?.filter((n) => !n.readAt).length ?? 0;

  const handleMarkAllRead = async () => {
    try {
      await markAllRead();
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Failed to mark notifications as read");
    }
  };

  const handlePrefChange = async (key: string, value: boolean) => {
    if (!prefs) return;
    setSaving(true);
    try {
      await savePrefs({
        overdueTaskAlerts: prefs.overdueTaskAlerts,
        moveInAlerts: prefs.moveInAlerts,
        eSignAlerts: prefs.eSignAlerts,
        documentAlerts: prefs.documentAlerts,
        workOrderOverdueAlerts: prefs.workOrderOverdueAlerts,
        familyMessageAlerts: prefs.familyMessageAlerts,
        incidentAlerts: prefs.incidentAlerts,
        medPassAlerts: prefs.medPassAlerts,
        timeOffAlerts: prefs.timeOffAlerts,
        carePlanReviewAlerts: prefs.carePlanReviewAlerts,
        clinicalReviewAlerts: prefs.clinicalReviewAlerts,
        [key]: value,
      });
      toast.success("Preferences saved");
    } catch {
      toast.error("Failed to save preferences");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Stay on top of alerts and updates</p>
        </div>
        {unreadCount > 0 && (
          <Button variant="ghost" size="sm" onClick={handleMarkAllRead} className="gap-2">
            <CheckCheck className="w-4 h-4" />
            Mark all read
          </Button>
        )}
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                  <AlertCircle className="w-4 h-4 text-red-700" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.overdueTasks}</p>
                  <p className="text-xs text-muted-foreground">Overdue Tasks</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-yellow-100 dark:bg-yellow-900/30 flex items-center justify-center">
                  <FileText className="w-4 h-4 text-yellow-700" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.pendingSigns}</p>
                  <p className="text-xs text-muted-foreground">Pending E-Signs</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                  <Bell className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{unreadCount}</p>
                  <p className="text-xs text-muted-foreground">Unread</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <CheckCheck className="w-4 h-4 text-green-700" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{notifications?.filter((n) => n.readAt).length ?? 0}</p>
                  <p className="text-xs text-muted-foreground">Read</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Phones and tablets: setup sits up top so it isn't buried under the feed */}
      <div className="lg:hidden"><DeviceSetupCard /></div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Notification Feed */}
        <div className="lg:col-span-2 space-y-3">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="mb-1">
              <TabsTrigger value="all">
                All
                {(notifications?.length ?? 0) > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-xs">{notifications?.length}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="unread">
                Unread
                {unreadCount > 0 && (
                  <Badge variant="secondary" className="ml-1.5 text-xs">{unreadCount}</Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="alerts">Smart Alerts</TabsTrigger>
            </TabsList>

            <TabsContent value={tab} className="mt-0">
              {notifications === undefined && (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
                </div>
              )}

              {notifications !== undefined && filtered.length === 0 && (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Bell /></EmptyMedia>
                    <EmptyTitle>No notifications</EmptyTitle>
                    <EmptyDescription>
                      {tab === "unread" ? "You're all caught up!" : "Nothing here yet."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}

              <div className="space-y-2">
                {filtered.map((n) => {
                  const meta = getTypeMeta(n.type);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={n._id}
                      className={cn(
                        "flex gap-3 p-4 rounded-lg border cursor-pointer hover:bg-accent/50 transition-colors",
                        !n.readAt && "border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20",
                        n.readAt && "border-border",
                      )}
                      onClick={() => { if (!n.readAt) markRead({ id: n._id }); }}
                    >
                      <div className={cn(
                        "w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                        !n.readAt ? "bg-blue-100 dark:bg-blue-900/40" : "bg-accent",
                      )}>
                        <Icon className={cn("w-4 h-4", !n.readAt ? meta.color : "text-muted-foreground")} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <p className={cn("text-sm font-medium", !n.readAt && "text-foreground")}>{n.title}</p>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge variant="outline" className="text-xs">{meta.label}</Badge>
                            {!n.readAt && <div className="w-2 h-2 rounded-full bg-blue-500" />}
                          </div>
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5 leading-snug">{cleanBody(n.body)}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {formatDistanceToNow(new Date(n._creationTime), { addSuffix: true })}
                          {" · "}
                          {format(new Date(n._creationTime), "MMM d, h:mm a")}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Alert Preferences */}
        <div className="space-y-4">
          <div className="hidden lg:block"><DeviceSetupCard /></div>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Alert Preferences</CardTitle>
              <CardDescription className="text-xs">
                Choose which daily smart alerts you receive.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {prefs === undefined ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-6 w-full" />)}
                </div>
              ) : prefs === null ? (
                <p className="text-xs text-muted-foreground">Not available for your role.</p>
              ) : (
                ALERT_PREFS.map(({ key, label, desc }) => (
                  <div key={key} className="flex items-center justify-between">
                    <div>
                      <Label className="text-sm font-medium">{label}</Label>
                      <p className="text-xs text-muted-foreground">{desc}</p>
                    </div>
                    <Switch
                      checked={(prefs as unknown as Record<string, boolean>)[key] ?? false}
                      disabled={saving}
                      onCheckedChange={(v) => handlePrefChange(key, v)}
                    />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">About Smart Alerts</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground space-y-2">
              <p>Smart Alerts run every morning at 8:00 AM and automatically check for:</p>
              <ul className="list-disc list-inside space-y-1 text-xs">
                <li>Tasks past their due date</li>
                <li>Residents moving in within 7 or 1 day</li>
                <li>E-sign requests pending 7+ days</li>
                <li>Residents with incomplete documents</li>
                <li>Work orders past due date</li>
                <li>Family messages unread 24+ hours</li>
                <li>New incident reports filed today</li>
                <li>Time-off requests pending 48+ hours</li>
                <li>Care plans due for review</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <Authenticated>
      <NotificationsPageInner />
    </Authenticated>
  );
}
