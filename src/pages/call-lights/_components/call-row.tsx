import { useMutation } from "convex/react";
import { ClipboardPen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { REASON_LABELS, SOURCE_LABELS, durationLabel } from "@/convex/callLightLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { TONE_TEXT, dateTimeOf, timeOf, waitTone, type Call } from "../_lib/call-light-lib.ts";

type Props = { call: Call; goalMinutes: number; canDelete: boolean; showDate?: boolean };

/** A finished (or, in history, still open) call with its response time. */
export default function CallRow({ call, goalMinutes, canDelete, showDate }: Props) {
  const remove = useMutation(api.callLights.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const when = showDate ? dateTimeOf : timeOf;
  const seconds = call.responseSeconds;

  const onDelete = async () => {
    const ok = await confirm({ title: `Delete this call for ${call.residentName}?`, description: "It will no longer count toward response times. This can't be undone.", destructive: true, confirmLabel: "Delete" });
    if (!ok) return;
    try {
      await remove({ id: call._id });
      toast.success("Call deleted");
    } catch (err) {
      toast.error(errorText(err, "Couldn't delete the call"));
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5">
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-medium truncate">{call.residentName}</p>
          {call.reason && <Badge variant="secondary" className="text-xs">{REASON_LABELS[call.reason]}</Badge>}
          {call.enteredLater && <Badge variant="secondary" className="text-xs gap-1"><ClipboardPen className="w-3 h-3" />Entered later</Badge>}
        </div>
        <p className="text-xs text-muted-foreground truncate">
          {when(call.calledAt)} · {SOURCE_LABELS[call.source]}
          {call.answeredByName ? ` · answered by ${call.answeredByName}` : ""}
        </p>
        {call.notes && <p className="text-xs text-muted-foreground text-pretty">{call.notes}</p>}
      </div>
      {seconds === undefined ? (
        <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Waiting</Badge>
      ) : (
        <p className={cn("text-sm font-semibold tabular-nums font-mono", TONE_TEXT[waitTone(seconds, goalMinutes)])}>{durationLabel(seconds)}</p>
      )}
      {canDelete && (
        <Button size="icon" variant="ghost" aria-label="Delete call" onClick={onDelete} className="size-8 cursor-pointer text-muted-foreground">
          <Trash2 className="w-4 h-4" />
        </Button>
      )}
      {ConfirmDialog}
    </div>
  );
}
