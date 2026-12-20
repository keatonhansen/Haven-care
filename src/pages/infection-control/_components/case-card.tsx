import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { CheckCircle2, Hospital, MoreHorizontal, Pencil, Pill, RotateCcw, ShieldAlert, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { INFECTION_LABELS, ISOLATION_LABELS, validateResolve } from "@/convex/infectionControlLogic.ts";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dayText } from "../_lib/format.ts";


/** Whole days between two YYYY-MM-DD dates. */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function ResolveDialog({ row, onClose }: { row: Doc<"infection_cases">; onClose: () => void }) {
  const resolve = useMutation(api.infectionControl.resolve);
  const [today] = useState(todayLocal);
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const problem = validateResolve(row.onsetDate, date, today);

  const save = async () => {
    setBusy(true);
    try {
      await resolve({ caseId: row._id, resolvedDate: date, today });
      toast.success("Case resolved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't resolve the case"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Resolve {row.personName}'s infection</DialogTitle></DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="ic-resolved">Symptoms resolved on</Label>
          <Input id="ic-resolved" type="date" min={row.onsetDate} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          {row.isolation && <p className="text-xs text-muted-foreground">Isolation will be ended.</p>}
          {problem && <p className="text-xs text-destructive">{problem}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={!!problem || busy} className="cursor-pointer">{busy && <Spinner />}Resolve</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One infection case with its key facts and actions. */
export default function CaseCard({ row, onEdit, canDelete }: { row: Doc<"infection_cases">; onEdit: () => void; canDelete: boolean }) {
  const reopen = useMutation(api.infectionControl.reopen);
  const remove = useMutation(api.infectionControl.remove);
  const [resolving, setResolving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [today] = useState(todayLocal);
  const active = row.status === "active";
  const day = daysBetween(row.onsetDate, row.resolvedDate ?? today) + 1;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorText(err, "Something went wrong"));
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold truncate">{row.personName}</p>
            {row.unitNumber && <span className="text-xs text-muted-foreground">Apt {row.unitNumber}</span>}
            <Badge variant="secondary" className="text-[10px]">{row.personType === "staff" ? "Staff" : "Resident"}</Badge>
          </div>
          <p className="text-sm font-medium text-primary">{INFECTION_LABELS[row.infectionType]}</p>
          <p className="text-xs text-muted-foreground">
            Onset {dayText(row.onsetDate)} · {active ? `Day ${day}` : `Resolved ${dayText(row.resolvedDate ?? row.onsetDate)} (${plural(day, "day")})`}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 cursor-pointer" aria-label="Case actions"><MoreHorizontal className="w-4 h-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit} className="cursor-pointer"><Pencil className="w-4 h-4" />Edit</DropdownMenuItem>
            {active ? (
              <DropdownMenuItem onClick={() => setResolving(true)} className="cursor-pointer"><CheckCircle2 className="w-4 h-4" />Mark resolved</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => run(() => reopen({ caseId: row._id }), "Case reopened")} className="cursor-pointer"><RotateCcw className="w-4 h-4" />Reopen</DropdownMenuItem>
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

      <p className="mt-2 text-sm line-clamp-2">{row.symptoms}</p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {row.isolation && (
          <Badge className="bg-red-100 text-red-800 hover:bg-red-100 gap-1">
            <ShieldAlert className="w-3 h-3" />{row.isolationType ? ISOLATION_LABELS[row.isolationType] : "Isolation"}
          </Badge>
        )}
        {row.antibiotic && (
          <Badge variant="secondary" className="gap-1 max-w-full">
            <Pill className="w-3 h-3 shrink-0" /><span className="truncate">{row.antibiotic}{row.antibioticEnd ? ` until ${dayText(row.antibioticEnd)}` : ""}</span>
          </Badge>
        )}
        {row.hospitalized && <Badge variant="secondary" className="gap-1"><Hospital className="w-3 h-3" />Hospital</Badge>}
        {row.cultureResult && <Badge variant="secondary" className="max-w-full"><span className="truncate">Lab: {row.cultureResult}</span></Badge>}
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        {row.physicianNotified ? "Physician notified" : "Physician not yet notified"}
        {row.personType === "resident" && (row.familyNotified ? " · Family notified" : " · Family not yet notified")}
        {" · Logged by "}{row.reportedByName}
      </p>

      {resolving && <ResolveDialog row={row} onClose={() => setResolving(false)} />}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this case?</AlertDialogTitle>
            <AlertDialogDescription>Only delete cases entered by mistake. Resolve real cases instead so they stay in the monthly report.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => run(() => remove({ caseId: row._id }), "Case deleted")} className="bg-destructive text-white hover:bg-destructive/90 cursor-pointer">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
