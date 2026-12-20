import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { REVIEW_BADGE, dayLabel, quarterLabel } from "../_lib/format.ts";

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2", warn && value > 0 && "border-amber-500/50 bg-amber-50 dark:bg-amber-950/30")}>
      <p className="text-lg font-semibold leading-tight">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function SignForm({ locationId, quarter }: { locationId: Id<"locations">; quarter: string }) {
  const sign = useMutation(api.qa.signReview);
  const [findings, setFindings] = useState("");
  const [actions, setActions] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await sign({ locationId, quarter, findings, correctiveActions: actions });
      toast.success(`${quarterLabel(quarter)} review signed`);
    } catch (e) {
      toast.error(errorText(e, "Could not sign the review"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1">
        <Label htmlFor="findings">Findings and trends</Label>
        <Textarea id="findings" rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="e.g. Falls up in the evening on B hall; two med errors from late passes" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="actions">Corrective actions</Label>
        <Textarea id="actions" rows={3} value={actions} onChange={(e) => setActions(e.target.value)} placeholder="e.g. Added an evening rounding check; retrained med techs on pass windows" />
      </div>
      <Button onClick={submit} disabled={busy} className="w-full cursor-pointer">{busy && <Spinner />}<ShieldCheck className="w-4 h-4" />Sign as administrator</Button>
    </section>
  );
}

/** The quarter's incidents with corrective-action status, and the administrator's sign-off. */
export default function ReviewSheet({ locationId, quarter, canSign, onClose }: { locationId: Id<"locations">; quarter: string | null; canSign: boolean; onClose: () => void }) {
  const data = useQuery(api.qa.quarterDetail, quarter ? { locationId, quarter } : "skip");
  return (
    <Sheet open={!!quarter} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{quarter ? `${quarterLabel(quarter)} incident review` : "Incident review"}</SheetTitle>
          <SheetDescription>{data ? `${dayLabel(data.start)} – ${dayLabel(data.end)} · R432-270-7` : "R432-270-7"}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6 space-y-4">
          {data === undefined ? (
            <Skeleton className="h-60 w-full" />
          ) : data === null ? (
            <p className="text-sm text-muted-foreground">This quarter could not be loaded.</p>
          ) : (
            <>
              <Badge className={cn("text-xs", REVIEW_BADGE[data.status].className)}>{REVIEW_BADGE[data.status].label}</Badge>
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Incidents" value={data.summary.total} />
                <Stat label="Medication errors" value={data.summary.medicationErrors} warn />
                <Stat label="With injury" value={data.summary.injuries} warn />
                <Stat label="State-reportable" value={data.summary.stateReportable} warn />
                <Stat label="Not signed off" value={data.summary.notSignedOff} warn />
                <Stat label="Open actions" value={data.summary.openActions} warn />
              </div>

              {data.summary.byType.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {data.summary.byType.map((t) => <Badge key={t.type} variant="secondary" className="text-xs">{t.label}: {t.count}</Badge>)}
                </div>
              )}

              <section className="space-y-1.5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Incidents this quarter</h4>
                {data.incidents.length === 0 ? (
                  <p className="text-sm text-muted-foreground rounded-lg border px-3 py-3">No incidents were reported this quarter.</p>
                ) : (
                  <div className="rounded-lg border divide-y">
                    {data.incidents.map((i) => (
                      <div key={i._id} className="px-3 py-2.5 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span className="font-medium">{i.typeLabel}</span>
                          <span className="text-muted-foreground">· {i.residentName} · {dayLabel(i.incidentDate)}</span>
                          {i.stateReportable && <Badge variant="destructive" className="text-[10px]">State-reportable</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2">{i.description}</p>
                        <div className="flex flex-wrap gap-3 text-xs">
                          <span className={cn("flex items-center gap-1", i.signedOff ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                            {i.signedOff ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                            {i.signedOff ? "Investigation signed off" : "Investigation open"}
                          </span>
                          {i.actions.length > 0 && (
                            <span className="text-muted-foreground">{i.actions.length - i.openActions}/{i.actions.length} corrective actions done</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {data.review ? (
                <section className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-sm">
                  <p className="flex items-center gap-1.5 font-medium"><ShieldCheck className="w-4 h-4" />Signed by {data.review.signedByName} on {dayLabel(data.review.signedAt.slice(0, 10))}</p>
                  <div><p className="text-xs font-medium text-muted-foreground">Findings</p><p className="whitespace-pre-wrap">{data.review.findings}</p></div>
                  <div><p className="text-xs font-medium text-muted-foreground">Corrective actions</p><p className="whitespace-pre-wrap">{data.review.correctiveActions}</p></div>
                </section>
              ) : canSign ? (
                <SignForm key={data.quarter} locationId={locationId} quarter={data.quarter} />
              ) : (
                <p className="text-sm text-muted-foreground">The administrator signs this review.</p>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
