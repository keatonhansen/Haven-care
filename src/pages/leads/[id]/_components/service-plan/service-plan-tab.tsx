import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import type { FunctionReturnType } from "convex/server";
import { AlertTriangle, BellRing, CheckCircle2, ChevronRight, Circle, ClipboardList, FileDown, PenLine, Phone, Plus, Timer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { ChangeRow } from "@/convex/servicePlans.ts";
import { daysBetween, describeDue } from "@/convex/clinicalReviewLogic.ts";
import { PLAN_DUE_DAYS, describeNoticeTimer, noticeState } from "@/convex/servicePlanLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { useNow } from "@/pages/time-clock/_lib/use-now.ts";
import { DUE_STYLES, fmtDay } from "../../_lib/due-styles.ts";
import { printChangeLog } from "../../_lib/service-plan-print.ts";
import { LogChangeDialog, NoticeDialog, RnSignDialog } from "./change-dialogs.tsx";
import PlanEditor from "./plan-editor.tsx";
import { runPdf } from "@/lib/pdf.ts";

type Data = NonNullable<FunctionReturnType<typeof api.servicePlans.forResident>>;

const NOTICE_STYLES = {
  notified: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  notified_late: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  late: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
} as const;

function Step({ done, label }: { done: boolean; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", done ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
      {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}{label}
    </span>
  );
}

/** New admissions without a signed plan: "Day 3 of 7" until the initial plan is due. */
function InitialPlanCountdown({ moveInDate, hasSigned, today }: { moveInDate: string | null; hasSigned: boolean; today: string }) {
  if (hasSigned || !moveInDate || moveInDate > today) return null;
  const day = daysBetween(moveInDate, today) + 1;
  if (day > PLAN_DUE_DAYS) return <StatusBadge tone="critical" icon={Timer}>Day {day} · initial plan late</StatusBadge>;
  return <StatusBadge tone={day >= PLAN_DUE_DAYS - 1 ? "critical" : "warning"} icon={Timer}>Day {day} of {PLAN_DUE_DAYS}</StatusBadge>;
}

function PlanCard({ data, leadId, myName }: { data: Data; leadId: Id<"leads">; myName: string }) {
  const create = useMutation(api.servicePlans.createPlan);
  const [openId, setOpenId] = useState<Id<"service_plans"> | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayLocal();
  const { due, plans } = data;
  const draft = plans.find((p) => p.status === "draft");
  const current = plans.find((p) => p.status === "signed");
  const open = plans.find((p) => p._id === openId);
  // A plan is compared with the signed plan before it
  const previousFor = (id: Id<"service_plans">) => plans.slice(plans.findIndex((p) => p._id === id) + 1).find((p) => p.status === "signed")?.items ?? null;
  const dueLabel = due.status === "missing" ? "Not on file" : due.status === "ok" ? "Current" : describeDue(due.dueDate ?? today, today);

  const start = async () => {
    setBusy(true);
    try { setOpenId(await create({ leadId, planDate: today })); } catch (err) { toast.error(errorText(err, "Couldn't start the plan")); } finally { setBusy(false); }
  };

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="basis-full sm:basis-0 sm:flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 font-semibold"><ClipboardList className="w-4 h-4 text-primary" />Service plan</h3>
              <Badge className={DUE_STYLES[due.status]}>{dueLabel}</Badge>
              <InitialPlanCountdown moveInDate={data.moveInDate} hasSigned={!!current} today={today} />
            </div>
            <p className="text-xs text-muted-foreground">{due.detail}{due.dueDate ? ` · due ${fmtDay(due.dueDate)}` : ""}. What, who, how and how often, with a reason for each change.</p>
          </div>
          {data.canPlan && (draft
            ? <Button size="sm" onClick={() => setOpenId(draft._id)} className="cursor-pointer">Continue draft</Button>
            : <Button size="sm" onClick={start} disabled={busy} className="cursor-pointer">{busy ? <Spinner /> : <Plus className="w-4 h-4" />}{current ? "Revise plan" : "New plan"}</Button>)}
        </div>

        {current ? (
          <div className="rounded-lg border divide-y">
            {current.items.filter((i) => !i.discontinued).map((i) => (
              <div key={i.key} className="px-3 py-2.5 grid gap-1 sm:grid-cols-[1.2fr_1fr_1fr] sm:gap-3">
                <p className="text-sm font-medium">{i.service}</p>
                <p className="text-xs text-muted-foreground sm:text-sm">{i.provider} · {i.frequency}</p>
                <p className="text-xs text-muted-foreground sm:text-sm">{i.method}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">No signed service plan yet.</p>
        )}

        {plans.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">History</p>
            <div className="rounded-lg border divide-y">
              {plans.map((p) => (
                <button key={p._id} type="button" onClick={() => setOpenId(p._id)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-muted/50 cursor-pointer">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{fmtDay(p.planDate)} · {plural(p.items.filter((i) => !i.discontinued).length, "service")}</p>
                    <p className="text-xs text-muted-foreground truncate">{p.status === "signed" ? `Signed by ${p.coordinatorName}` : "Draft"}</p>
                  </div>
                  <Badge variant={p.status === "signed" ? "default" : "secondary"}>{p.status === "signed" ? "Signed" : "Draft"}</Badge>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
      {open && (
        <PlanEditor key={open._id + open.status} plan={open} previous={previousFor(open._id)} residentName={data.residentName}
          canPlan={data.canPlan} defaultName={myName} onClose={() => setOpenId(null)} />
      )}
    </Card>
  );
}

function ChangeItem({ c, canLog, canRnSign, onNotify, onSign }: {
  c: ChangeRow; canLog: boolean; canRnSign: boolean; onNotify: () => void; onSign: () => void;
}) {
  const now = useNow(30_000);
  const state = noticeState(c.observedAt, c.notifiedAt ?? null, now);
  const noticeLabel = {
    notified: "Notified on time",
    notified_late: "Notified late",
    pending: describeNoticeTimer(c.observedAt, now),
    late: `Notice ${describeNoticeTimer(c.observedAt, now)}`,
  }[state];

  return (
    <div className="px-3 py-3 space-y-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">{c.change}</p>
          <p className="text-xs text-muted-foreground">
            {new Date(c.observedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {c.staffName}, {c.staffPosition}
          </p>
        </div>
        {c.closed ? <Badge className={NOTICE_STYLES.notified}>Closed</Badge> : <Badge className={NOTICE_STYLES[state]}>{noticeLabel}</Badge>}
      </div>
      <p className="text-xs"><span className="text-muted-foreground">Intervention:</span> {c.intervention}</p>
      {c.notifiedAt && (
        <p className="text-xs text-muted-foreground">
          Family notified at {new Date(c.notifiedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} by {c.notifiedByName ?? "staff"} · told {c.notifiedName} by {c.notifiedMethod?.replace("_", " ")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Step done={!!c.notifiedAt} label="Responsible party told" />
        <Step done={!!c.rnSignedAt} label={c.rnName ? `RN: ${c.rnName}` : "RN signature"} />
        <Step done={c.followUp.reassessed} label="Reassessed" />
        <Step done={c.followUp.planUpdated} label="Plan updated" />
      </div>
      {(!c.notifiedAt && canLog) || (!c.rnSignedAt && canRnSign) ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {!c.notifiedAt && canLog && <Button size="sm" variant={state === "late" ? "destructive" : "default"} onClick={onNotify} className="cursor-pointer"><Phone className="w-3.5 h-3.5" />Record notice</Button>}
          {!c.rnSignedAt && canRnSign && <Button size="sm" variant="secondary" onClick={onSign} className="cursor-pointer"><PenLine className="w-3.5 h-3.5" />RN sign</Button>}
        </div>
      ) : null}
    </div>
  );
}

function ChangeLogCard({ data, leadId, myName, myPosition }: { data: Data; leadId: Id<"leads">; myName: string; myPosition: string }) {
  const logAccess = useRecordAccessLog();
  const [logging, setLogging] = useState(false);
  const [notify, setNotify] = useState<ChangeRow | null>(null);
  const [signing, setSigning] = useState<Id<"significant_changes"> | null>(null);
  const open = data.changes.filter((c) => !c.closed).length;
  const rp = data.responsibleParty;

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="basis-full sm:basis-0 sm:flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 font-semibold"><BellRing className="w-4 h-4 text-primary" />Significant change log</h3>
              {open > 0 && <Badge className={NOTICE_STYLES.pending}>{open} open</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">
              Tell the responsible party within 24 hours{rp.name ? `: ${rp.name}${rp.relationship ? ` (${rp.relationship})` : ""}${rp.phone ? `, ${rp.phone}` : ""}` : ". No POA on file"}.
            </p>
          </div>
          <div className="flex gap-2">
            {data.changes.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => { logAccess({ kind: "print", leadId, what: "Significant change log (PDF)" }); void runPdf(() => printChangeLog([...data.changes].reverse(), data.residentName, data.roomNumber)); }} className="cursor-pointer">
                <FileDown className="w-4 h-4" />Print
              </Button>
            )}
            {data.canLog && <Button size="sm" onClick={() => setLogging(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log change</Button>}
          </div>
        </div>
        {!rp.name && (
          <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="w-3.5 h-3.5" />Add a POA on the POA / Contact tab so staff know who to call.</p>
        )}
        {data.changes.length > 0 ? (
          <div className="rounded-lg border divide-y">
            {data.changes.map((c) => (
              <ChangeItem key={c._id} c={c} canLog={data.canLog} canRnSign={data.canRnSign} onNotify={() => setNotify(c)} onSign={() => setSigning(c._id)} />
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">No significant changes logged.</p>
        )}
      </CardContent>
      {logging && <LogChangeDialog leadId={leadId} defaultStaff={myName} defaultPosition={myPosition} onClose={() => setLogging(false)} />}
      {notify && (
        <NoticeDialog id={notify._id} observedAt={notify.observedAt}
          defaultName={rp.name ? `${rp.name}${rp.relationship ? ` (${rp.relationship})` : ""}` : ""} onClose={() => setNotify(null)} />
      )}
      {signing && <RnSignDialog id={signing} defaultName={myName} onClose={() => setSigning(null)} />}
    </Card>
  );
}

/** Utah service plan and significant change log for one resident. */
export default function ServicePlanTab({ leadId }: { leadId: Id<"leads"> }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.servicePlans.forResident, { leadId, today });
  const me = useQuery(api.users.getCurrentUser);

  if (data === undefined) return <div className="space-y-4"><Skeleton className="h-48 w-full rounded-xl" /><Skeleton className="h-40 w-full rounded-xl" /></div>;
  if (data === null) return <p className="py-8 text-center text-sm text-muted-foreground">Only clinical staff can view service plans.</p>;
  const myName = me?.name ?? "";
  const myPosition = me?.title ?? "";

  return (
    <div className="space-y-4">
      <PlanCard data={data} leadId={leadId} myName={myName} />
      <ChangeLogCard data={data} leadId={leadId} myName={myName} myPosition={myPosition} />
    </div>
  );
}
