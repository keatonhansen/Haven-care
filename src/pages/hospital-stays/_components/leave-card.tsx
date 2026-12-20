import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import {
  CalendarClock, CheckCircle2, ClipboardCheck, DoorOpen, LogIn, MapPin, MoreHorizontal, Pencil, Trash2, XCircle,
} from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { LEAVE_LABELS, RETURN_CHECKS, RETURN_CHECK_LABELS, openChecks } from "@/convex/residentLeavesLogic.ts";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { cn } from "@/lib/utils.ts";
import { AWAY_BADGE } from "@/lib/away.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dayText, durationText, whenText } from "../_lib/format.ts";
import { ChecklistDialog, EndDialog } from "./return-dialogs.tsx";

type Row = Doc<"resident_leaves">;
type Props = { row: Row; canCheck: boolean; canDelete: boolean; onEdit: () => void };

const STATUS_BADGE: Record<Row["status"], { text: string; className: string }> = {
  out: { text: "Out now", className: AWAY_BADGE },
  returned: { text: "Returned", className: "bg-emerald-100 text-emerald-800 border border-emerald-200" },
  did_not_return: { text: "Did not return", className: "bg-muted text-muted-foreground border" },
};

/** One hospital stay or leave with its status, return checklist and actions. */
export default function LeaveCard({ row, canCheck, canDelete, onEdit }: Props) {
  const remove = useMutation(api.residentLeaves.remove);
  const [ending, setEnding] = useState<"returned" | "closed" | null>(null);
  const [checking, setChecking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [today] = useState(todayLocal);
  const [nowIso] = useState(() => new Date().toISOString());
  const open = openChecks(row);
  const overdue = row.status === "out" && !!row.expectedReturn && row.expectedReturn < today;
  const badge = STATUS_BADGE[row.status];

  const doDelete = async () => {
    try {
      await remove({ leaveId: row._id });
      toast.success("Entry deleted");
    } catch (err) {
      toast.error(errorText(err, "Couldn't delete"));
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold truncate">{row.residentName}</p>
            {row.unitNumber && <span className="text-xs text-muted-foreground">Apt {row.unitNumber}</span>}
            <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-medium", badge.className)}>{badge.text}</span>
          </div>
          <p className="text-sm font-medium text-primary">{LEAVE_LABELS[row.kind]}</p>
          <p className="text-sm break-words">{row.reason}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 cursor-pointer" aria-label="Actions"><MoreHorizontal className="w-4 h-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit} className="cursor-pointer"><Pencil className="w-4 h-4" />Edit details</DropdownMenuItem>
            {row.status === "out" && (
              <DropdownMenuItem onClick={() => setEnding("closed")} className="cursor-pointer"><XCircle className="w-4 h-4" />Close without return</DropdownMenuItem>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setDeleting(true)} className="text-destructive cursor-pointer"><Trash2 className="w-4 h-4" />Delete</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid gap-1 text-xs text-muted-foreground">
        <p className="flex items-center gap-1.5"><DoorOpen className="size-3.5 shrink-0" />Left {whenText(row.outAt)}{row.status === "out" ? ` · ${durationText(row.outAt, nowIso)} ago` : ""}</p>
        {row.destination && <p className="flex items-center gap-1.5"><MapPin className="size-3.5 shrink-0" /><span className="truncate">{row.destination}</span></p>}
        {row.status === "out" && row.expectedReturn && (
          <p className={cn("flex items-center gap-1.5", overdue && "text-amber-800 font-medium")}>
            <CalendarClock className="size-3.5 shrink-0" />{overdue ? "Was expected back" : "Expected back"} {dayText(row.expectedReturn)}
          </p>
        )}
        {row.endedAt && (
          <p className="flex items-center gap-1.5">
            <LogIn className="size-3.5 shrink-0" />
            {row.status === "returned" ? "Back" : "Ended"} {whenText(row.endedAt)} · away {durationText(row.outAt, row.endedAt)}
          </p>
        )}
        {row.outcomeNote && <p className="break-words">Outcome: {row.outcomeNote}</p>}
      </div>

      {row.status === "returned" && (
        <div className="flex flex-wrap gap-1.5">
          {RETURN_CHECKS.map((c) => {
            const done = !!row[c];
            return (
              <Badge key={c} variant="secondary" className={cn("gap-1", done ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>
                {done ? <CheckCircle2 className="size-3" /> : <span className="size-3 rounded-full border border-current" />}
                {RETURN_CHECK_LABELS[c]}
              </Badge>
            );
          })}
        </div>
      )}
      {row.returnNotes && <p className="text-xs text-muted-foreground break-words">Return notes: {row.returnNotes}</p>}

      <div className="flex flex-wrap items-center gap-2 pt-1 mt-auto">
        {row.status === "out" && (
          <Button size="sm" onClick={() => setEnding("returned")} className="cursor-pointer"><LogIn className="w-4 h-4" />Mark back</Button>
        )}
        {row.status === "returned" && canCheck && (
          <Button size="sm" variant={open.length ? "default" : "secondary"} onClick={() => setChecking(true)} className="cursor-pointer">
            <ClipboardCheck className="w-4 h-4" />{open.length ? `Return checklist (${open.length} left)` : "View checklist"}
          </Button>
        )}
        <span className="text-xs text-muted-foreground ml-auto">Logged by {row.loggedByName}</span>
      </div>

      {ending && <EndDialog row={row} mode={ending} onClose={() => setEnding(null)} />}
      {checking && <ChecklistDialog row={row} onClose={() => setChecking(false)} />}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription>Only delete entries made by mistake. Real hospital stays count toward the hospitalization rate.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doDelete} className="bg-destructive text-white hover:bg-destructive/90 cursor-pointer">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
