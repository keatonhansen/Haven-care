import { useState } from "react";
import { useMutation } from "convex/react";
import { Clock, Heart, MapPin, MoreHorizontal, Undo2, Trash2, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { daysWaiting, isOverdue } from "@/convex/packageLogLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ReturnDialog from "./return-dialog.tsx";
import { dateTimeOf, itemTitle, waitingLabel, type PackageItem } from "./package-format.ts";

type Props = { item: PackageItem; canDelete: boolean; showResident?: boolean; now: number };

const STATUS_BADGE: Record<PackageItem["status"], { label: string; className: string }> = {
  waiting: { label: "Waiting", className: "bg-primary/10 text-primary border-primary/20" },
  delivered: { label: "Handed off", className: "bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-800" },
  returned: { label: "Returned to sender", className: "bg-muted text-muted-foreground" },
};

/** One package or piece of mail, with who logged it and who handed it off. */
export default function PackageRow({ item, canDelete, showResident, now }: Props) {
  const reopen = useMutation(api.packageLog.reopen);
  const remove = useMutation(api.packageLog.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [returning, setReturning] = useState(false);
  const waiting = item.status === "waiting";
  const overdue = waiting && isOverdue(item.receivedAt, now);
  const title = itemTitle(item);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorText(err, "Something went wrong"));
    }
  };

  const onDelete = async () => {
    const ok = await confirm({ title: "Delete this entry?", description: "Only delete entries logged by mistake. This can't be undone.", destructive: true, confirmLabel: "Delete" });
    if (ok) await run(() => remove({ id: item._id }), "Entry deleted");
  };

  return (
    <div className={cn("flex items-start gap-3 rounded-lg border bg-card p-3", overdue && "border-amber-300 dark:border-amber-700")}>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-sm">{title}</p>
          {!waiting && <Badge variant="outline" className={cn("text-xs", STATUS_BADGE[item.status].className)}>{STATUS_BADGE[item.status].label}</Badge>}
          {waiting && (
            <Badge variant="outline" className={cn("text-xs gap-1", overdue ? "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800" : "")}>
              <Clock className="w-3 h-3" />{waitingLabel(daysWaiting(item.receivedAt, now))}
            </Badge>
          )}
          {item.familyUpdateId && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Heart className="w-3 h-3" />Family told</span>}
        </div>
        {showResident && <p className="text-sm text-muted-foreground">For <span className="text-foreground">{item.residentName}</span>{item.unitNumber ? ` · Apt ${item.unitNumber}` : ""}</p>}
        {item.description && <p className="text-sm text-pretty">{item.description}</p>}
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span>Received {dateTimeOf(item.receivedAt)} by {item.receivedByName}</span>
          {item.storedAt && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{item.storedAt}</span>}
          {item.trackingNumber && <span className="font-mono break-all">#{item.trackingNumber}</span>}
        </p>
        {item.status === "delivered" && item.closedAt && (
          <p className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
            <PackageCheck className="w-3 h-3 shrink-0" />Picked up by {item.handedTo} · {dateTimeOf(item.closedAt)} · handed off by {item.closedByName}
          </p>
        )}
        {item.status === "returned" && item.closedAt && (
          <p className="text-xs text-muted-foreground">Returned {dateTimeOf(item.closedAt)} by {item.closedByName}</p>
        )}
        {item.closeNote && <p className="text-xs text-muted-foreground text-pretty">{item.closeNote}</p>}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label="More actions" className="cursor-pointer text-muted-foreground shrink-0 -mr-1 -mt-1"><MoreHorizontal className="w-4 h-4" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {waiting ? (
            <DropdownMenuItem onClick={() => setReturning(true)} className="cursor-pointer"><Undo2 className="w-4 h-4" />Return to sender</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => run(() => reopen({ id: item._id }), "Moved back to waiting")} className="cursor-pointer"><Undo2 className="w-4 h-4" />Move back to waiting</DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem onClick={onDelete} className="cursor-pointer text-destructive focus:text-destructive"><Trash2 className="w-4 h-4" />Delete entry</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {returning && <ReturnDialog id={item._id} title={`${title} for ${item.residentName}`} onClose={() => setReturning(false)} />}
      {ConfirmDialog}
    </div>
  );
}
