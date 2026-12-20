import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, ClipboardList, FileWarning, MoreHorizontal, Trash2, User } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { CATEGORY_LABELS, STATUS_LABELS, isConcernOverdue } from "@/convex/councilLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { displayDate, LEVEL_STYLE, localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { CONCERN_STATUS_STYLE, type Concern, type StaffOption } from "../_lib/council.ts";
import { FollowUpDialog } from "./concern-dialogs.tsx";

type Props = {
  concern: Concern;
  staff: StaffOption[];
  canManage: boolean;
  meId: string;
  /** Show which meeting it came from (used for old business and the open list). */
  showMeeting?: boolean;
};

export default function ConcernCard({ concern, staff, canManage, meId, showMeeting }: Props) {
  const toGrievance = useMutation(api.council.toGrievance);
  const toTask = useMutation(api.council.toTask);
  const remove = useMutation(api.council.removeConcern);
  const { confirm, ConfirmDialog } = useConfirm();
  const [editing, setEditing] = useState(false);
  const overdue = isConcernOverdue(concern, localToday());
  const canFollowUp = canManage || concern.ownerId === meId;

  const run = async (fn: () => Promise<unknown>, ok: string, fallback: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorText(err, fallback));
    }
  };

  const onDelete = async () => {
    const yes = await confirm({ title: "Delete this concern?", description: "It will be removed from this meeting and future agendas.", confirmLabel: "Delete", destructive: true });
    if (yes) await run(() => remove({ id: concern._id }), "Concern deleted", "Couldn't delete the concern");
  };

  return (
    <div className={cn("rounded-xl border bg-card p-4 space-y-3", overdue && "border-red-300 dark:border-red-900")}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={cn("border-0", CONCERN_STATUS_STYLE[concern.status])}>{STATUS_LABELS[concern.status]}</Badge>
            <Badge variant="secondary">{CATEGORY_LABELS[concern.category]}</Badge>
            {overdue && <Badge className={cn("border-0", LEVEL_STYLE.bad)}>Overdue</Badge>}
            {showMeeting && (
              <Link to={`/resident-council/${concern.meetingId}`} className="text-xs text-muted-foreground hover:underline cursor-pointer">
                From {displayDate(concern.meetingDate)}
              </Link>
            )}
          </div>
          <p className="text-sm whitespace-pre-wrap break-words">{concern.concern}</p>
          {concern.raisedByName && <p className="text-xs text-muted-foreground">Raised by {concern.raisedByName}</p>}
        </div>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="cursor-pointer shrink-0" aria-label="More actions"><MoreHorizontal className="w-4 h-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!!concern.grievanceId} className="cursor-pointer"
                onClick={() => run(() => toGrievance({ id: concern._id }), "Filed in the grievance log", "Couldn't file the grievance")}>
                <FileWarning className="w-4 h-4" />{concern.grievanceId ? "Already a grievance" : "File as grievance"}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!!concern.taskId} className="cursor-pointer"
                onClick={() => run(() => toTask({ id: concern._id }), concern.ownerName ? `Task created for ${concern.ownerName}` : "Task created", "Couldn't create the task")}>
                <ClipboardList className="w-4 h-4" />{concern.taskId ? "Task already created" : "Create task"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" className="cursor-pointer" onClick={onDelete}>
                <Trash2 className="w-4 h-4" />Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><User className="w-3.5 h-3.5" />{concern.ownerName ?? "No owner yet"}</span>
        <span className={cn("flex items-center gap-1", overdue && "text-red-700 dark:text-red-400 font-medium")}>
          <CalendarClock className="w-3.5 h-3.5" />{concern.dueDate ? `Due ${displayDate(concern.dueDate)}` : "No due date"}
        </span>
        {concern.grievanceId && <Link to="/quality-assurance" className="hover:underline cursor-pointer">In grievance log</Link>}
        {concern.taskId && <Link to="/tasks" className="hover:underline cursor-pointer">Task created</Link>}
      </div>

      {concern.response && (
        <div className="rounded-lg bg-muted/60 p-3 text-sm">
          <p className="text-xs font-medium text-muted-foreground mb-1">
            Response{concern.respondedByName ? ` from ${concern.respondedByName}` : ""}
          </p>
          <p className="whitespace-pre-wrap break-words">{concern.response}</p>
        </div>
      )}

      {canFollowUp && (
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)} className="cursor-pointer">
          {concern.status === "resolved" ? "Edit follow-up" : "Follow up"}
        </Button>
      )}
      {editing && <FollowUpDialog concern={concern} staff={staff} canManage={canManage} onClose={() => setEditing(false)} />}
      {ConfirmDialog}
    </div>
  );
}
