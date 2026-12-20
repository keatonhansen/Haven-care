import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertOctagon, ClipboardPlus, FileText, FlaskConical, Phone } from "lucide-react";
import { FLAG_LABELS, STATE_LABELS, labState } from "@/convex/labsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { FLAG_TEXT, STATE_STYLE, rangeText, type Lab } from "./lab-lib.ts";
import ResultDialog from "./result-dialog.tsx";
import { CancelLabDialog, ReviewDialog } from "./review-dialogs.tsx";

type Props = { lab: Lab; today: string; canEdit: boolean; canReview: boolean; showResident?: boolean };

/** One lab order or result, with the actions the viewer is allowed to take. */
export default function LabItem({ lab, today, canEdit, canReview, showResident }: Props) {
  const [dialog, setDialog] = useState<"result" | "review" | "cancel" | null>(null);
  const state = labState(lab, today);

  return (
    <div className={cn("rounded-xl border bg-card p-3 sm:p-4 space-y-3", lab.critical && state === "needs_review" && "border-destructive/60")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", STATE_STYLE[state])}>
          {lab.critical && <AlertOctagon className="w-3 h-3" />}{lab.critical && state === "needs_review" ? "Critical · needs review" : STATE_LABELS[state]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">
            {lab.testName}
            {showResident && lab.residentName && (
              <> · <Link to={`/leads/${lab.leadId}?tab=medical`} className="hover:underline cursor-pointer">{lab.residentName}</Link></>
            )}
            {showResident && lab.unit && <span className="text-xs font-normal text-muted-foreground"> Unit {lab.unit}</span>}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Ordered {displayDate(lab.orderedOn)}{lab.orderedBy && ` by ${lab.orderedBy}`}
            {lab.status === "pending" ? ` · Due ${displayDate(lab.dueOn)}` : lab.resultedOn ? ` · Resulted ${displayDate(lab.resultedOn)}` : ""}
            {lab.labName && ` · ${lab.labName}`}
          </p>
          {lab.physicianOrderLabel && (
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"><ClipboardPlus className="w-3 h-3" />From order: {lab.physicianOrderLabel}</p>
          )}
          {lab.notes && <p className="text-xs text-muted-foreground mt-1 text-pretty">{lab.notes}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {lab.reportUrl && (
            <Button asChild size="sm" variant="ghost" className="cursor-pointer">
              <a href={lab.reportUrl} target="_blank" rel="noreferrer"><FileText className="w-4 h-4" />Report</a>
            </Button>
          )}
          {lab.status === "pending" && canEdit && (
            <>
              <Button size="sm" onClick={() => setDialog("result")} className="cursor-pointer"><FlaskConical className="w-4 h-4" />Enter results</Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog("cancel")} className="cursor-pointer text-muted-foreground">Cancel</Button>
            </>
          )}
          {state === "needs_review" && canReview && (
            <Button size="sm" variant={lab.critical ? "destructive" : "default"} onClick={() => setDialog("review")} className="cursor-pointer">Review</Button>
          )}
        </div>
      </div>

      {lab.components.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b">
                <th className="py-1 pr-3 font-medium">Test</th><th className="py-1 pr-3 font-medium">Result</th>
                <th className="py-1 pr-3 font-medium">Range</th><th className="py-1 font-medium">Flag</th>
              </tr>
            </thead>
            <tbody>
              {lab.components.map((c, i) => (
                <tr key={`${c.name}-${i}`} className="border-b last:border-0">
                  <td className="py-1 pr-3">{c.name}</td>
                  <td className={cn("py-1 pr-3 tabular-nums", FLAG_TEXT[c.flag])}>{c.value}{c.unit && <span className="text-xs text-muted-foreground font-normal"> {c.unit}</span>}</td>
                  <td className="py-1 pr-3 text-xs text-muted-foreground tabular-nums">{rangeText(c.low, c.high)}</td>
                  <td className={cn("py-1 text-xs", FLAG_TEXT[c.flag])}>{c.flag === "normal" ? "" : FLAG_LABELS[c.flag]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lab.summary && <p className="text-xs text-muted-foreground text-pretty">Lab comment: {lab.summary}</p>}
      {lab.reviewedAt && (
        <p className="text-xs rounded-lg bg-muted px-3 py-2 text-pretty">
          <span className="font-medium">Reviewed by {lab.reviewedByName}</span>
          {lab.providerNotified && <span className="inline-flex items-center gap-1 ml-2 text-muted-foreground"><Phone className="w-3 h-3" />Provider notified</span>}
          <br />{lab.reviewNote}
        </p>
      )}
      {lab.status === "cancelled" && <p className="text-xs text-muted-foreground">Cancelled by {lab.cancelledByName}: {lab.cancelReason}</p>}

      {dialog === "result" && <ResultDialog lab={lab} onClose={() => setDialog(null)} />}
      {dialog === "review" && <ReviewDialog lab={lab} onClose={() => setDialog(null)} />}
      {dialog === "cancel" && <CancelLabDialog lab={lab} onClose={() => setDialog(null)} />}
    </div>
  );
}
