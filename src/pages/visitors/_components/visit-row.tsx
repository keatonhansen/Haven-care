import { useState } from "react";
import { useMutation } from "convex/react";
import { Clock, LogOut, Phone, Tablet, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { dateTimeOf, durationLabel, reasonLabel, sinceLabel, timeOf, type Visit } from "../_lib/format.ts";

type Props = { visit: Visit; canDelete: boolean; stale?: boolean; showDate?: boolean };

/** One visit: who, who they're seeing, when, and sign-out. */
export default function VisitRow({ visit, canDelete, stale, showDate }: Props) {
  const signOut = useMutation(api.visitorLog.signOut);
  const remove = useMutation(api.visitorLog.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const isIn = visit.status === "in";
  const when = showDate || stale ? dateTimeOf : timeOf;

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
    const ok = await confirm({ title: `Delete ${visit.visitorName}'s visit?`, description: "Only delete entries made by mistake. This can't be undone.", destructive: true, confirmLabel: "Delete" });
    if (ok) await run(() => remove({ id: visit._id }), "Visit deleted");
  };

  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border bg-card p-3 sm:p-4", stale && "border-amber-300 dark:border-amber-700")}>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold truncate">{visit.visitorName}</p>
          <Badge variant="secondary" className="text-xs">{reasonLabel(visit)}</Badge>
          {visit.selfService && <Badge variant="secondary" className="text-xs gap-1"><Tablet className="w-3 h-3" />Tablet</Badge>}
          {stale && <Badge className="text-xs bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800">Still signed in from an earlier day</Badge>}
        </div>
        <p className="text-sm text-muted-foreground truncate">Visiting <span className="text-foreground">{visit.visitingName || "—"}</span></p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><Clock className="w-3 h-3" />In {when(visit.signedInAt)}
            {isIn ? ` · ${sinceLabel(visit.signedInAt)}` : visit.signedOutAt ? ` · Out ${timeOf(visit.signedOutAt)} (${durationLabel(visit)})` : ""}
          </span>
          {visit.phone && <a href={`tel:${visit.phone}`} className="flex items-center gap-1 hover:text-foreground cursor-pointer"><Phone className="w-3 h-3" />{visit.phone}</a>}
          <span>Signed in by {visit.signedInByName}{visit.signedOutByName ? ` · out by ${visit.signedOutByName}` : ""}</span>
        </p>
        {visit.notes && <p className="text-xs text-muted-foreground text-pretty">{visit.notes}</p>}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {isIn && (
          <Button size="sm" disabled={busy} onClick={() => run(() => signOut({ id: visit._id }), `${visit.visitorName} signed out`)} className="cursor-pointer">
            {busy ? <Spinner /> : <LogOut className="w-4 h-4" />}Sign out
          </Button>
        )}
        {canDelete && (
          <Button size="icon" variant="ghost" aria-label="Delete visit" disabled={busy} onClick={onDelete} className="cursor-pointer text-muted-foreground">
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>
      {ConfirmDialog}
    </div>
  );
}
