import { useState } from "react";
import { useMutation } from "convex/react";
import { BellRing, ChevronDown, Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { CALL_REASONS, REASON_LABELS, SOURCE_LABELS, durationLabel, waitSeconds, type CallReason } from "@/convex/callLightLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { TONE_CARD, TONE_TEXT, timeOf, waitTone, type Call } from "../_lib/call-light-lib.ts";

type Props = { call: Call; nowMs: number; goalMinutes: number; canDelete: boolean };

/** A call still waiting: live timer, and one tap to mark it answered. */
export default function OpenCallCard({ call, nowMs, goalMinutes, canDelete }: Props) {
  const answer = useMutation(api.callLights.answer);
  const remove = useMutation(api.callLights.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const waited = waitSeconds(call.calledAt, new Date(nowMs).toISOString());
  const tone = waitTone(waited, goalMinutes);

  const onAnswer = async (reason?: CallReason) => {
    setBusy(true);
    try {
      const res = await answer({ id: call._id, reason });
      toast.success(res.alreadyAnswered ? "Someone already answered this call" : `Answered in ${durationLabel(res.responseSeconds)}`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't mark it answered"));
      setBusy(false);
    }
  };

  const onDelete = async () => {
    const ok = await confirm({ title: "Remove this call?", description: "Use this for a light that was pressed by mistake or logged twice.", destructive: true, confirmLabel: "Remove" });
    if (!ok) return;
    try {
      await remove({ id: call._id });
      toast.success("Call removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the call"));
    }
  };

  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border-2 bg-card p-3 sm:p-4", TONE_CARD[tone])}>
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className={cn("grid place-items-center size-11 shrink-0 rounded-full bg-muted", TONE_TEXT[tone])}>
          <BellRing className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold truncate">{call.residentName}{call.room && call.leadId ? <span className="font-normal text-muted-foreground"> · Room {call.room}</span> : ""}</p>
          <p className="text-xs text-muted-foreground">{SOURCE_LABELS[call.source]} · since {timeOf(call.calledAt)}</p>
        </div>
        <p className={cn("ml-auto text-2xl font-bold tabular-nums font-mono", TONE_TEXT[tone])} aria-label="Waiting time">{durationLabel(waited)}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <div className="flex">
          <Button disabled={busy} onClick={() => onAnswer()} className="rounded-r-none cursor-pointer flex-1 sm:flex-none">
            {busy ? <Spinner /> : <Check className="w-4 h-4" />}Answered
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={busy} aria-label="Answered, with a reason" className="rounded-l-none border-l border-primary-foreground/20 px-2 cursor-pointer">
                <ChevronDown className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Answered: what they needed</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {CALL_REASONS.map((r) => (
                <DropdownMenuItem key={r} onSelect={() => onAnswer(r)} className="cursor-pointer">{REASON_LABELS[r]}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {canDelete && (
          <Button size="icon" variant="ghost" aria-label="Remove call" onClick={onDelete} className="cursor-pointer text-muted-foreground">
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>
      {ConfirmDialog}
    </div>
  );
}
