import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { ImageIcon, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import { CATEGORY_LABELS, STATUSES, STATUS_LABELS, type BelongingStatus } from "@/convex/belongingsLogic.ts";
import { money } from "@/convex/trustLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { BelongingItem } from "./belongings-lib.ts";

const STATUS_STYLES: Record<BelongingStatus, string> = {
  in_room: "",
  returned: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  donated: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  discarded: "bg-muted text-muted-foreground",
  missing: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
};

type Props = { item: BelongingItem; onEdit: () => void; onPhoto: (url: string) => void };

/** One belonging with its photo, value, who logged it, and the move-out outcome menu. */
export default function ItemRow({ item, onEdit, onPhoto }: Props) {
  const setStatus = useMutation(api.belongings.setStatus);
  const remove = useMutation(api.belongings.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorText(err, "Something went wrong"));
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    const ok = await confirm({
      title: `Remove ${item.item}?`,
      description: "Only remove entries added by mistake. If the item left the room, mark what happened to it instead.",
      destructive: true, confirmLabel: "Remove",
    });
    if (ok) await run(() => remove({ id: item._id }), "Item removed");
  };

  return (
    <div className={cn("flex gap-3 rounded-xl border bg-card p-3", item.status === "missing" && "border-red-300 dark:border-red-800")}>
      {item.photoUrl ? (
        <button type="button" onClick={() => onPhoto(item.photoUrl!)} className="shrink-0 cursor-pointer" aria-label={`View photo of ${item.item}`}>
          <img src={item.photoUrl} alt={item.item} className="w-14 h-14 rounded-lg object-cover border" />
        </button>
      ) : (
        <div className="w-14 h-14 shrink-0 rounded-lg bg-muted flex items-center justify-center">
          <ImageIcon className="w-5 h-5 text-muted-foreground/50" />
        </div>
      )}
      <div className="flex-1 min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="font-medium truncate">{item.quantity > 1 && <span className="text-muted-foreground">{item.quantity} × </span>}{item.item}</p>
          {item.status !== "in_room" && <Badge variant="secondary" className={cn("text-xs", STATUS_STYLES[item.status])}>{STATUS_LABELS[item.status]}</Badge>}
        </div>
        {item.description && <p className="text-sm text-muted-foreground text-pretty line-clamp-2">{item.description}</p>}
        <p className="text-xs text-muted-foreground">
          {CATEGORY_LABELS[item.category]}
          {item.valueCents !== undefined && <> · <span className="text-foreground font-medium">{money(item.valueCents)}</span></>}
          {" · "}Added {format(new Date(`${item.addedOn}T12:00:00`), "MMM d, yyyy")} by {item.addedByName}
        </p>
        {item.reviewedByName && (
          <p className="text-xs text-muted-foreground">
            {STATUS_LABELS[item.status]} by {item.reviewedByName}{item.statusNote ? `: ${item.statusNote}` : ""}
          </p>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" disabled={busy} aria-label="Item actions" className="shrink-0 cursor-pointer">
            <MoreHorizontal className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onEdit} className="cursor-pointer"><Pencil className="w-4 h-4" />Edit</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Mark as</DropdownMenuLabel>
          {STATUSES.filter((s) => s !== item.status).map((s) => (
            <DropdownMenuItem key={s} className="cursor-pointer" onClick={() => run(() => setStatus({ id: item._id, status: s }), `Marked ${STATUS_LABELS[s].toLowerCase()}`)}>
              {STATUS_LABELS[s]}
            </DropdownMenuItem>
          ))}
          {item.canRemove && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onDelete} className="cursor-pointer text-destructive focus:text-destructive">
                <Trash2 className="w-4 h-4" />Remove
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {ConfirmDialog}
    </div>
  );
}
