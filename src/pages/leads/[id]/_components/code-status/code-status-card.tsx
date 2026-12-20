import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, FileCheck2, FileText, History, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CODE_STATUS_LABELS, FORM_KIND_LABELS, boardFlags, isExpired } from "@/convex/codeStatusLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import CodeStatusBadge from "@/components/code-status-badge.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { FLAG_COLORS, FLAG_LABELS } from "@/lib/code-status.ts";
import { displayDate, localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import FormDialog from "./form-dialog.tsx";
import ReviewDialog from "./review-dialog.tsx";
import type { CodeStatusView, DirectiveForm } from "./code-status-lib.ts";

/** Code status, signed forms on file and review history. Shown at the top of the Medical tab. */
export default function CodeStatusCard({ leadId }: { leadId: Id<"leads"> }) {
  const view = useQuery(api.codeStatus.forResident, { leadId });
  const [reviewing, setReviewing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  if (view === undefined) return <Skeleton className="h-40 w-full" />;
  if (view === null) return null;

  const today = localToday();
  const active = view.forms.filter((f) => f.active);
  const retired = view.forms.filter((f) => !f.active);
  const flags = boardFlags(view.status ?? undefined, view.nextReview ?? undefined, active.map((f) => ({ kind: f.kind, expiresOn: f.expiresOn ?? undefined })), today);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> Code Status & Advance Directives</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <CodeStatusBadge status={view.status} className="text-sm px-3 py-1" />
          {view.status && view.status !== "unknown" && <span className="text-sm font-medium">{CODE_STATUS_LABELS[view.status]}</span>}
        </div>
        {view.notes && <p className="text-sm text-pretty">{view.notes}</p>}

        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><History className="w-3.5 h-3.5" />Last reviewed: {view.reviewedOn ? displayDate(view.reviewedOn) : "never"}</span>
          <span className="flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5" />Next review: {view.nextReview ? displayDate(view.nextReview) : "not set"}</span>
        </div>

        {flags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {flags.map((f) => (
              <span key={f} className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", FLAG_COLORS[f])}>
                <ShieldAlert className="w-3 h-3" />{FLAG_LABELS[f]}
              </span>
            ))}
          </div>
        )}

        {view.canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setReviewing(true)} className="cursor-pointer">
              <ShieldCheck className="w-4 h-4" />{view.status && view.status !== "unknown" ? "Review / change" : "Record code status"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Add signed form</Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Only nursing, clinical or admin staff can change code status.</p>
        )}

        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Forms on file</h4>
          {active.length === 0 ? (
            <p className="text-sm text-muted-foreground">No signed forms recorded.</p>
          ) : (
            active.map((f) => <FormRow key={f._id} form={f} canEdit={view.canEdit} today={today} />)
          )}
        </section>

        {(view.reviews.length > 0 || retired.length > 0) && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => setShowHistory((s) => !s)} className="cursor-pointer -ml-2">
              <History className="w-4 h-4" />{showHistory ? "Hide history" : "Show history"}
            </Button>
            {showHistory && <HistoryList view={view} retired={retired} />}
          </div>
        )}
      </CardContent>

      {reviewing && <ReviewDialog leadId={leadId} current={view.status} currentNotes={view.notes} onClose={() => setReviewing(false)} />}
      {adding && <FormDialog leadId={leadId} hasActive={(k) => active.some((f) => f.kind === k)} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function FormRow({ form, canEdit, today }: { form: DirectiveForm; canEdit: boolean; today: string }) {
  const retire = useMutation(api.codeStatus.retireForm);
  const { confirm, ConfirmDialog } = useConfirm();
  const expired = isExpired(form.expiresOn ?? undefined, today);

  const onRetire = async () => {
    const ok = await confirm({ title: "Retire this form?", description: "Use this when the form was revoked or replaced. It stays in the history.", confirmLabel: "Retire" });
    if (!ok) return;
    try {
      await retire({ id: form._id });
      toast.success("Form retired");
    } catch (err) {
      toast.error(errorText(err, "Couldn't retire the form"));
    }
  };

  return (
    <div className="flex items-start gap-3 rounded-lg border p-3">
      <FileCheck2 className={cn("w-4 h-4 mt-0.5 shrink-0", expired ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">{FORM_KIND_LABELS[form.kind]}</p>
        <p className="text-xs text-muted-foreground">
          Signed {displayDate(form.signedOn)}
          {form.physicianName && ` by ${form.physicianName}`}
          {form.expiresOn && (expired ? ` · Expired ${displayDate(form.expiresOn)}` : ` · Expires ${displayDate(form.expiresOn)}`)}
        </p>
        {form.notes && <p className="text-xs text-muted-foreground mt-1 text-pretty">{form.notes}</p>}
      </div>
      <div className="flex shrink-0 gap-1">
        {form.fileUrl && (
          <Button asChild size="sm" variant="ghost" className="cursor-pointer">
            <a href={form.fileUrl} target="_blank" rel="noreferrer"><FileText className="w-4 h-4" />View</a>
          </Button>
        )}
        {canEdit && <Button size="sm" variant="ghost" onClick={onRetire} className="cursor-pointer text-muted-foreground">Retire</Button>}
      </div>
      {ConfirmDialog}
    </div>
  );
}

function HistoryList({ view, retired }: { view: CodeStatusView; retired: DirectiveForm[] }) {
  return (
    <div className="mt-2 space-y-3">
      {view.reviews.map((r) => (
        <div key={r._id} className="text-sm border-l-2 pl-3">
          <p className="font-medium">
            {r.previousStatus && r.previousStatus !== r.status
              ? `Changed ${CODE_STATUS_LABELS[r.previousStatus]} → ${CODE_STATUS_LABELS[r.status]}`
              : `Confirmed ${CODE_STATUS_LABELS[r.status]}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {displayDate(r.reviewedOn)} by {r.reviewedByName}{r.confirmedWith && ` · with ${r.confirmedWith}`} · next review {displayDate(r.nextReviewOn)}
          </p>
          {r.notes && <p className="text-xs text-muted-foreground text-pretty">{r.notes}</p>}
        </div>
      ))}
      {retired.map((f) => (
        <div key={f._id} className="text-sm border-l-2 border-dashed pl-3 text-muted-foreground">
          <p>{FORM_KIND_LABELS[f.kind]} signed {displayDate(f.signedOn)} (retired{f.retiredByName ? ` by ${f.retiredByName}` : ""})</p>
          {f.fileUrl && <a href={f.fileUrl} target="_blank" rel="noreferrer" className="text-xs underline cursor-pointer">View scan</a>}
        </div>
      ))}
    </div>
  );
}
