import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { Bell, CheckCheck, AlertCircle, FileText, Calendar, ClipboardCheck, Wrench, Shirt, MessageSquare, ShieldAlert, UserCog, BookHeart } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { useNavigate } from "react-router-dom";

const TYPE_META: Record<string, { icon: React.ElementType; color: string }> = {
  work_order:             { icon: Wrench,         color: "text-orange-700" },
  work_order_overdue:     { icon: Wrench,         color: "text-red-700" },
  laundry:                { icon: Shirt,          color: "text-purple-600" },
  service_request:        { icon: Bell,           color: "text-blue-600" },
  move_in:                { icon: Calendar,       color: "text-green-700" },
  move_in_upcoming:       { icon: Calendar,       color: "text-green-700" },
  task_overdue:           { icon: AlertCircle,    color: "text-red-700" },
  esign_pending:          { icon: FileText,       color: "text-yellow-700" },
  documents_incomplete:   { icon: ClipboardCheck, color: "text-rose-700" },
  family_message_unread:  { icon: MessageSquare,  color: "text-blue-600" },
  incident_filed:         { icon: ShieldAlert,    color: "text-red-700" },
  time_off_pending:       { icon: UserCog,        color: "text-violet-600" },
  scan_arrived:           { icon: FileText,       color: "text-amber-700" },
  life_story:             { icon: BookHeart,      color: "text-rose-700" },
};

function cleanBody(body: string) {
  return body.replace(/^\[\d{4}-\d{2}-\d{2}\]\S+\s/, "");
}

function NotificationBellInner() {
  const notifications = useQuery(api.notifications.listForCurrentUser, { limit: 20 });
  const unread = useQuery(api.notifications.unreadCount);
  const markRead = useMutation(api.notifications.markRead);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  const handleMarkAllRead = async () => {
    try { await markAllRead(); } catch { /* noop */ }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="relative p-2 rounded-md hover:bg-accent transition-colors cursor-pointer"
          aria-label="Notifications"
        >
          <Bell className="w-4 h-4 text-muted-foreground" />
          {(unread ?? 0) > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full bg-red-500 flex items-center justify-center px-1">
              <span className="text-white text-[10px] font-bold leading-none">{unread! > 99 ? "99+" : unread}</span>
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h3 className="font-semibold text-sm">Notifications</h3>
          <div className="flex items-center gap-2">
            {(unread ?? 0) > 0 && (
              <button
                onClick={handleMarkAllRead}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y">
          {notifications === undefined && (
            <div className="p-4 text-center text-xs text-muted-foreground">Loading...</div>
          )}
          {notifications?.length === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">No notifications yet</div>
          )}
          {notifications?.map((n) => {
            const meta = TYPE_META[n.type] ?? { icon: Bell, color: "text-muted-foreground" };
            const Icon = meta.icon;
            return (
              <div
                key={n._id}
                className={cn(
                  "flex gap-3 px-4 py-3 cursor-pointer hover:bg-accent/50 transition-colors",
                  !n.readAt && "bg-blue-50/50 dark:bg-blue-950/20",
                )}
                onClick={() => { if (!n.readAt) markRead({ id: n._id }); }}
              >
                <div className={cn(
                  "w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                  !n.readAt ? "bg-blue-100 dark:bg-blue-900/40" : "bg-accent",
                )}>
                  <Icon className={cn("w-3.5 h-3.5", !n.readAt ? meta.color : "text-muted-foreground")} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={cn("text-xs font-medium leading-snug", !n.readAt && "text-foreground")}>{n.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug line-clamp-2">{cleanBody(n.body)}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(n._creationTime), { addSuffix: true })}
                  </p>
                </div>
                {!n.readAt && <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1.5" />}
              </div>
            );
          })}
        </div>
        <div className="border-t px-4 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs"
            onClick={() => { setOpen(false); navigate("/notifications"); }}
          >
            View all notifications
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function NotificationBell() {
  return (
    <Authenticated>
      <NotificationBellInner />
    </Authenticated>
  );
}
