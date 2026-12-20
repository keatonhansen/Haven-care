import { useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import StaffAuthGate from "@/components/offline/staff-auth-gate.tsx";
import SavedCopyNote from "@/components/offline/saved-copy-note.tsx";
import { useOfflineSnapshot } from "@/hooks/use-offline-snapshot.ts";
import { format, addDays, subDays, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import NameAvatar from "@/components/name-avatar.tsx";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Pill,
  CheckCircle2,
  XCircle,
  PauseCircle,
  MinusCircle,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  HeartPulse,
  Lock,
  FileWarning,
} from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import SupplyBadge from "./_components/supply-badge.tsx";
import { PrnFollowUpDialog, type FollowUpTarget } from "../med-safety/_components/prn-follow-ups.tsx";
import { classifyDose, localDay } from "@/lib/med-safety.ts";
import type { AwayInfo } from "@/convex/residentLeaves.ts";
import AwayBadge from "@/components/away-badge.tsx";
import { useLinkParam } from "@/hooks/use-link-param.ts";
import { isInEffect, isPassWindow, minutesIntoDay, windowPhase } from "@/convex/medPassLogic.ts";
import { MED_ASSIST_LEVELS, REFUSAL_REASONS, doseBlocker, givenLabel, type MedAssistLevel, type RefusalReason } from "@/convex/medAssistLogic.ts";
import { cosignDeadline, describeDeadline } from "@/convex/medOversightLogic.ts";
import { MedAssistBadge } from "@/pages/leads/[id]/_components/med-assist-card.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import MedErrorDialog, { type MedErrorTarget } from "./_components/med-error-dialog.tsx";
import MedLogLinks from "./_components/med-log-links.tsx";
import type { FunctionReturnType } from "convex/server";

type PassAlert = FunctionReturnType<typeof api.medAssist.passAlerts>[string];

const DUE_FILTER = "due";

const PRN_RESULT_LABEL = { effective: "Effective", partial: "Partly effective", not_effective: "Not effective" } as const;

// ─── Types ────────────────────────────────────────────────────────────────────

type AdminStatus = "given" | "refused" | "held" | "na";
type AnyAdminStatus = AdminStatus | "pending";

const TIME_WINDOWS = ["morning", "noon", "evening", "bedtime"] as const;
type TimeWindow = typeof TIME_WINDOWS[number];

const TW_LABELS: Record<string, string> = {
  morning: "Morning", noon: "Noon", evening: "Evening", bedtime: "Bedtime", prn: "PRN",
};

const TW_TIMES: Record<string, string> = {
  morning: "8 AM", noon: "12 PM", evening: "5 PM", bedtime: "9 PM",
};

const STATUS_CONFIG: Record<AdminStatus, { label: string; icon: React.FC<{ className?: string }>; color: string; bg: string }> = {
  given: { label: "Given", icon: CheckCircle2, color: "text-green-700", bg: "bg-green-100" },
  refused: { label: "Refused", icon: XCircle, color: "text-red-700", bg: "bg-red-100" },
  held: { label: "Held", icon: PauseCircle, color: "text-amber-700", bg: "bg-amber-100" },
  na: { label: "N/A", icon: MinusCircle, color: "text-muted-foreground", bg: "bg-muted" },
};

// ─── Admin Dialog ─────────────────────────────────────────────────────────────

type AdminTarget = {
  medicationId: Id<"medications">;
  leadId: Id<"leads">;
  date: string;
  timeWindow: string;
  medName: string;
  dose: string;
  currentStatus?: AdminStatus;
  currentNote?: string;
  currentRefusal?: RefusalReason;
  isPrn: boolean;
  assistLevel?: MedAssistLevel;
  waiverOnFile: boolean;
  isControlled: boolean;
};

/** Must match MIN_CORRECTION_REASON in convex/medRulesLogic.ts */
const MIN_CORRECTION_REASON = 10;

function AdminDialog({
  target,
  onClose,
  onReportError,
}: {
  target: AdminTarget;
  onClose: () => void;
  onReportError: () => void;
}) {
  const [status, setStatus] = useState<AdminStatus>(target.currentStatus ?? "given");
  const [note, setNote] = useState(target.currentNote ?? "");
  const [prnReason, setPrnReason] = useState("");
  const [refusal, setRefusal] = useState<RefusalReason | undefined>(target.currentRefusal);
  const [notifyRn, setNotifyRn] = useState(false);
  const [saving, setSaving] = useState(false);
  // Rule 2.5: a controlled substance marked given needs a second staff member's PIN
  const [witnessId, setWitnessId] = useState<Id<"users"> | undefined>();
  const [witnessPin, setWitnessPin] = useState("");
  // Rule 2.3: changing an already charted dose needs a reason
  const [correctionReason, setCorrectionReason] = useState("");
  const isCorrection = !!target.currentStatus;
  const needsWitness = target.isControlled && status === "given";
  const witnesses = useQuery(api.medications.witnessOptions, needsWitness ? { leadId: target.leadId } : "skip");

  const record = useMutation(api.medications.recordAdministration);
  const undo = useMutation(api.medications.undoAdministration);

  const handleSave = async () => {
    if (target.isPrn && !prnReason.trim() && status === "given") {
      toast.error("Please enter a reason for PRN administration");
      return;
    }
    if (status === "held" && !note.trim()) {
      toast.error("Please enter a note for held status");
      return;
    }
    const blocker = doseBlocker({ level: target.assistLevel, familyWaiverOnFile: target.waiverOnFile, status, note, refusalReason: status === "refused" ? refusal : undefined });
    if (blocker) {
      toast.error(blocker);
      return;
    }
    if (needsWitness && (!witnessId || !/^\d{4}$/.test(witnessPin))) {
      toast.error("Controlled substance: pick a witness and have them enter their 4-digit PIN");
      return;
    }
    if (isCorrection && correctionReason.trim().length < MIN_CORRECTION_REASON) {
      toast.error(`This dose is already charted. Explain the correction in at least ${MIN_CORRECTION_REASON} characters.`);
      return;
    }
    setSaving(true);
    try {
      const res = await record({
        medicationId: target.medicationId,
        leadId: target.leadId,
        date: target.date,
        timeWindow: target.timeWindow,
        status,
        note: note.trim() || undefined,
        prnReason: prnReason.trim() || undefined,
        refusalReason: status === "refused" ? refusal : undefined,
        notifyRn: status === "refused" ? notifyRn : undefined,
        correctionReason: isCorrection ? correctionReason.trim() : undefined,
        witnessId: needsWitness ? witnessId : undefined,
        witnessPin: needsWitness ? witnessPin : undefined,
      });
      if (res && !res.ok) {
        // Wrong witness PIN: nothing was charted; keep the dialog open for another try
        toast.error(res.message);
        setWitnessPin("");
        return;
      }
      toast.success(`Recorded as ${status === "given" ? givenLabel(target.assistLevel) : STATUS_CONFIG[status].label}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Failed to record administration"));
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    setSaving(true);
    try {
      await undo({
        medicationId: target.medicationId,
        leadId: target.leadId,
        date: target.date,
        timeWindow: target.timeWindow,
      });
      toast.success("Administration cleared");
      onClose();
    } catch {
      toast.error("Failed to undo");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pill className="w-4 h-4 text-primary" />
            {target.medName}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground bg-muted rounded-md px-3 py-2">
            {target.dose} · {TW_LABELS[target.timeWindow]}
          </div>
          <div className="space-y-1">
            <MedAssistBadge level={target.assistLevel} waiverOnFile={target.waiverOnFile} />
            {target.assistLevel && <p className="text-xs text-muted-foreground">{MED_ASSIST_LEVELS[target.assistLevel].detail}</p>}
          </div>

          <div className="space-y-2">
            <Label>Status</Label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(STATUS_CONFIG) as AdminStatus[]).map((s) => {
                const cfg = STATUS_CONFIG[s];
                const Icon = cfg.icon;
                return (
                  <button
                    key={s}
                    onClick={() => setStatus(s)}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-all cursor-pointer",
                      status === s
                        ? `${cfg.bg} ${cfg.color} border-current`
                        : "border-border hover:bg-accent",
                    )}
                  >
                    <Icon className="w-4 h-4" /> {s === "given" ? givenLabel(target.assistLevel) : cfg.label}
                  </button>
                );
              })}
            </div>
          </div>

          {status === "refused" && (
            <div className="space-y-2">
              <Label>Refusal reason *</Label>
              <Select value={refusal ?? ""} onValueChange={(v) => setRefusal(v as RefusalReason)}>
                <SelectTrigger className="cursor-pointer"><SelectValue placeholder="Pick a reason" /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(REFUSAL_REASONS) as RefusalReason[]).map((r) => <SelectItem key={r} value={r}>{REFUSAL_REASONS[r]}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={notifyRn} onCheckedChange={(v) => setNotifyRn(v === true)} />Notify the nurse
              </label>
            </div>
          )}

          {target.isPrn && status === "given" && (
            <div className="space-y-1.5">
              <Label>PRN Reason *</Label>
              <Textarea
                value={prnReason}
                onChange={(e) => setPrnReason(e.target.value)}
                placeholder="Reason medication was needed..."
                rows={2}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Note {status === "held" || (status === "refused" && refusal === "other") ? "*" : "(optional)"}</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add a note..."
              rows={2}
            />
          </div>

          {needsWitness && (
            <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
              <Label className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />Witness required (controlled substance) *</Label>
              <Select value={witnessId ?? ""} onValueChange={(v) => setWitnessId(v as Id<"users">)}>
                <SelectTrigger className="cursor-pointer">
                  <SelectValue placeholder={witnesses === undefined ? "Loading..." : witnesses.length ? "Pick the witnessing staff member" : "No eligible witness on file"} />
                </SelectTrigger>
                <SelectContent>
                  {(witnesses ?? []).map((w) => (
                    <SelectItem key={w._id} value={w._id} disabled={!w.hasPin}>
                      {w.name}{w.hasPin ? "" : " (needs a station PIN)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={witnessPin}
                onChange={(e) => setWitnessPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="Witness enters their 4-digit PIN"
                aria-label="Witness PIN"
              />
            </div>
          )}

          {isCorrection && (
            <div className="space-y-1.5">
              <Label>Correction reason *</Label>
              <Textarea
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Why is this charted dose being changed?"
                rows={2}
              />
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onReportError} disabled={saving} className="cursor-pointer">
              <FileWarning className="w-3.5 h-3.5" />Report med error
            </Button>
            {target.currentStatus && (
              <Button variant="ghost" size="sm" onClick={handleUndo} disabled={saving}>
                Clear
              </Button>
            )}
            <Button className="flex-1" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Resident Med Pass Card ───────────────────────────────────────────────────

type ResidentEntry = {
  leadId: Id<"leads">;
  residentName: string;
  unitNumber: string | null;
  entries: {
    med: {
      _id: Id<"medications">;
      name: string;
      dose: string;
      route: string;
      type: string;
      timeWindows: string[];
      instructions?: string;
      dosesRemaining?: number;
      openRefillRequestId?: Id<"refill_requests">;
      isControlled?: boolean;
      startDate?: string;
      endDate?: string;
    };
    windows: {
      timeWindow: string;
      admin: {
        _id: Id<"med_administrations">;
        status: AnyAdminStatus;
        note?: string;
        administeredAt?: string;
        prnReason?: string;
        prnEffectiveness?: "effective" | "partial" | "not_effective";
        refusalReason?: string;
        rnNotified?: boolean;
      } | null;
      away: boolean;
    }[];
  }[];
  totalDue: number;
  totalGiven: number;
  away: AwayInfo | null;
};

function ResidentMedCard({
  resident,
  date,
  activeWindow,
  onAdminister,
  onFollowUp,
  alert,
}: {
  resident: ResidentEntry;
  date: string;
  activeWindow: string;
  onAdminister: (target: AdminTarget) => void;
  onFollowUp: (target: FollowUpTarget) => void;
  alert: PassAlert | undefined;
}) {
  const [expanded, setExpanded] = useState(true);
  const now = new Date();
  const nowMinutes = minutesIntoDay(date, localDay(now), now);

  // "due" shows only uncharted doses whose pass window is open now or already past
  const needsGiving = (med: ResidentEntry["entries"][number]["med"], w: ResidentEntry["entries"][number]["windows"][number]) =>
    isPassWindow(w.timeWindow) &&
    med.type !== "prn" &&
    isInEffect(med, date) &&
    !w.away &&
    (!w.admin || w.admin.status === "pending") &&
    windowPhase(w.timeWindow, nowMinutes) !== "upcoming";

  const windowEntries = resident.entries.flatMap((e) =>
    e.windows
      .filter((w) =>
        activeWindow === DUE_FILTER ? needsGiving(e.med, w) : activeWindow === "all" || w.timeWindow === activeWindow,
      )
      .map((w) => ({ med: e.med, window: w })),
  );

  if (windowEntries.length === 0) return null;

  const givenCount = windowEntries.filter((e) => e.window.admin?.status === "given").length;
  const complete = givenCount === windowEntries.length;
  const hasIssues = windowEntries.some((e) =>
    e.window.admin?.status === "refused" || e.window.admin?.status === "held",
  );

  return (
    <div className="border rounded-xl bg-card overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-accent/50 transition-colors cursor-pointer"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-3">
          {/* Calm name colour; completion and problems are shown by the counter on the right */}
          <NameAvatar name={resident.residentName} className="size-8" />
          <div className="text-left">
            <p className="font-medium text-sm">{resident.residentName}</p>
            {resident.unitNumber && (
              <p className="text-xs text-muted-foreground">Unit {resident.unitNumber}</p>
            )}
            {resident.away && <AwayBadge away={resident.away} className="mt-0.5" />}
            {alert && <MedAssistBadge level={alert.level as MedAssistLevel | null} waiverOnFile={alert.waiverOnFile} />}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {hasIssues && <AlertTriangle className="w-4 h-4 text-amber-700" />}
          <span className={cn("text-xs font-medium", complete ? "text-green-700" : "text-muted-foreground")}>
            {givenCount}/{windowEntries.length}
          </span>
          {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
        </div>
      </button>

      {expanded && alert && alert.pendingCosigns.length > 0 && (
        <div className="border-t px-3 py-2">
          <StatusBanner tone="warning" to="/med-safety?tab=cosign" action="Co-sign queue">
            <span className="font-medium">Medication change awaiting nurse co-sign.</span>{" "}
            {alert.pendingCosigns.map((c) => `${c.medName}: ${c.summary} (${describeDeadline(cosignDeadline(c.enteredAt), Date.now())})`).join(" · ")}
          </StatusBanner>
        </div>
      )}
      {expanded && (
        <div className="border-t divide-y">
          {windowEntries.map(({ med, window: w }) => {
            const admin = w.admin;
            const status = admin?.status;
            // "pending" from backend means not yet administered — treat as no-config
            const cfg = (status && status !== "pending") ? STATUS_CONFIG[status as AdminStatus] : null;
            const Icon = cfg?.icon;
            const isPending = !admin || status === "pending";
            // Only flag late/missed while the order is in effect on this day
            const inEffect = (!med.startDate || med.startDate <= date) && (!med.endDate || med.endDate >= date);
            const doseState = w.timeWindow === "prn" || !inEffect || (w.away && isPending)
              ? null
              : classifyDose({ date, timeWindow: w.timeWindow, status: isPending ? null : (status ?? null), administeredAt: admin?.administeredAt ?? null }, now);

            return (
              <div
                key={`${med._id}|${w.timeWindow}`}
                className="flex items-center justify-between px-4 py-3 gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm truncate">{med.name}</span>
                    <span className="text-xs text-muted-foreground">{med.dose}</span>
                    {med.type === "prn" && (
                      <Badge variant="outline" className="text-xs h-4 px-1">PRN</Badge>
                    )}
                    {med.isControlled && (
                      <span title="Controlled substance" className="inline-flex items-center gap-0.5 text-[11px] font-medium text-purple-700 dark:text-purple-300">
                        <Lock className="w-3 h-3" /> C
                      </span>
                    )}
                    <SupplyBadge
                      medicationId={med._id}
                      medName={`${med.name} ${med.dose}`}
                      dosesRemaining={med.dosesRemaining}
                      refillPending={!!med.openRefillRequestId}
                    />
                  </div>
                  {med.instructions && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{med.instructions}</p>
                  )}
                  {admin?.refusalReason && (
                    <p className="text-xs text-amber-800 mt-0.5">
                      Refused: {REFUSAL_REASONS[admin.refusalReason as RefusalReason] ?? admin.refusalReason}{admin.rnNotified ? " · nurse notified" : ""}
                    </p>
                  )}
                  {admin?.note && (
                    <p className="text-xs text-amber-700 mt-0.5">Note: {admin.note}</p>
                  )}
                  {admin?.prnReason && (
                    <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">Reason: {admin.prnReason}</p>
                  )}
                  {admin?.prnEffectiveness && (
                    <p className="text-xs text-muted-foreground mt-0.5">Follow-up: {PRN_RESULT_LABEL[admin.prnEffectiveness]}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {admin?.status === "given" && w.timeWindow === "prn" && !admin.prnEffectiveness && (
                    <button
                      type="button"
                      onClick={() => onFollowUp({ _id: admin._id, medName: `${med.name} ${med.dose}`, residentName: resident.residentName, prnReason: admin.prnReason ?? null })}
                      className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 hover:opacity-90 cursor-pointer"
                    >
                      <HeartPulse className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Did it work?</span>
                    </button>
                  )}
                  {doseState === "late" && (
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Late</span>
                  )}
                  {doseState === "missed" && (
                    <span className="text-[11px] font-medium text-red-700 dark:text-red-400">Missed</span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {TW_LABELS[w.timeWindow]}
                    {TW_TIMES[w.timeWindow] && ` · ${TW_TIMES[w.timeWindow]}`}
                  </span>
                  <button
                    onClick={() =>
                      onAdminister({
                        medicationId: med._id,
                        leadId: resident.leadId,
                        date,
                        timeWindow: w.timeWindow,
                        medName: med.name,
                        dose: med.dose,
                        currentStatus: (admin?.status !== "pending" ? admin?.status : undefined) as AdminStatus | undefined,
                        currentNote: admin?.note,
                        currentRefusal: admin?.refusalReason as RefusalReason | undefined,
                        isPrn: med.type === "prn",
                        assistLevel: (alert?.level ?? undefined) as MedAssistLevel | undefined,
                        waiverOnFile: !!alert?.waiverOnFile,
                        isControlled: !!med.isControlled,
                      })
                    }
                    className={cn(
                      "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer",
                      cfg
                        ? `${cfg.bg} ${cfg.color} border-transparent`
                        : isPending
                        ? "bg-background border-border hover:bg-accent"
                        : "bg-background border-border",
                    )}
                  >
                    {Icon ? <Icon className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5 text-muted-foreground" />}
                    <span>{cfg ? cfg.label : w.away ? "Away" : "Pending"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

function MedicationPassInner() {
  const [date, setDate] = useState(() => localDay(new Date()));
  // The dashboard Med Pass tile links here with ?show=due
  const [linkedShow] = useLinkParam("show");
  const [activeWindow, setActiveWindow] = useState<string>(() => (linkedShow === "due" ? DUE_FILTER : "all"));
  const [adminTarget, setAdminTarget] = useState<AdminTarget | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<FollowUpTarget | null>(null);
  const [errorTarget, setErrorTarget] = useState<MedErrorTarget | null>(null);
  const [search, setSearch] = useState("");
  const [tzOffsetMinutes] = useState(() => new Date().getTimezoneOffset());

  const livePass = useQuery(api.medications.getMedPassAllResidents, { date, tzOffsetMinutes });
  const liveSummary = useQuery(api.medications.getDailyPassSummary, { date, tzOffsetMinutes });
  const { data: passData, savedAt } = useOfflineSnapshot(`medPass:${date}`, livePass);
  const { data: summary } = useOfflineSnapshot(`medPassSummary:${date}`, liveSummary);

  const isToday = date === localDay(new Date());

  const currentHour = new Date().getHours();
  const defaultWindow = useMemo(() => {
    if (currentHour < 10) return "morning";
    if (currentHour < 13) return "noon";
    if (currentHour < 18) return "evening";
    return "bedtime";
  }, [currentHour]);

  const filtered = useMemo(() => {
    if (!passData) return [];
    return passData.filter((r) =>
      r.residentName.toLowerCase().includes(search.toLowerCase()),
    );
  }, [passData, search]);

  const leadIds = useMemo(() => (passData ?? []).map((r) => r.leadId), [passData]);
  const alerts = useQuery(api.medAssist.passAlerts, leadIds.length > 0 ? { leadIds } : "skip");

  const totalResidents = filtered.length;
  const residentsComplete = filtered.filter((r) => r.totalGiven >= r.totalDue && r.totalDue > 0).length;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Pill className="w-5 h-5 text-primary" />
            <h1 className="text-2xl font-semibold">Medication Pass</h1>
          </div>
          <p className="text-muted-foreground text-sm">Daily eMAR — The Abbington</p>
          <MedLogLinks />
        </div>
        {/* Date nav */}
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => setDate(localDay(subDays(parseISO(date), 1)))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div className="text-center min-w-[120px]">
            <p className="font-semibold text-sm">{format(parseISO(date), "EEEE")}</p>
            <p className="text-xs text-muted-foreground">{format(parseISO(date), "MMMM d, yyyy")}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDate(localDay(addDays(parseISO(date), 1)))}
            disabled={isToday}
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          {!isToday && (
            <Button size="sm" variant="secondary" onClick={() => setDate(localDay(new Date()))}>
              Today
            </Button>
          )}
        </div>
      </div>

      {/* Summary bar */}
      <SavedCopyNote savedAt={savedAt} />
      {summary ? (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: "Scheduled", value: summary.totalDue, color: "text-foreground" },
            { label: "Given", value: summary.totalGiven, color: "text-green-700" },
            { label: "Due now", value: summary.dueNow ?? 0, color: (summary.dueNow ?? 0) > 0 ? "text-primary" : "text-muted-foreground" },
            { label: "Overdue", value: summary.overdue, color: summary.overdue > 0 ? "text-red-700" : "text-muted-foreground" },
            { label: "Not yet charted", value: summary.pending, color: "text-muted-foreground" },
          ].map(({ label, value, color }) => (
            <div key={label} className="bg-card border rounded-xl px-4 py-3 text-center">
              <p className={cn("text-2xl font-bold", color)}>{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setActiveWindow(DUE_FILTER)}
            className={cn(
              "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all cursor-pointer",
              activeWindow === DUE_FILTER ? "bg-primary text-primary-foreground border-transparent" : "border-border hover:bg-accent",
            )}
          >
            Due & overdue
          </button>
          <button
            onClick={() => setActiveWindow("all")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all cursor-pointer",
              activeWindow === "all" ? "bg-primary text-primary-foreground border-transparent" : "border-border hover:bg-accent",
            )}
          >
            All Times
          </button>
          {TIME_WINDOWS.map((tw) => {
            const isCurrent = tw === defaultWindow && isToday;
            return (
              <button
                key={tw}
                onClick={() => setActiveWindow(tw)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all cursor-pointer flex items-center gap-1.5",
                  activeWindow === tw ? "bg-primary text-primary-foreground border-transparent" : "border-border hover:bg-accent",
                  isCurrent && activeWindow !== tw && "border-primary/50 text-primary",
                )}
              >
                {isCurrent && <Clock className="w-3.5 h-3.5" />}
                {TW_LABELS[tw]}
                {TW_TIMES[tw] && <span className="text-xs opacity-70">{TW_TIMES[tw]}</span>}
              </button>
            );
          })}
          <button
            onClick={() => setActiveWindow("prn")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all cursor-pointer",
              activeWindow === "prn" ? "bg-primary text-primary-foreground border-transparent" : "border-border hover:bg-accent",
            )}
          >
            PRN
          </button>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search resident..."
          className="border rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 bg-background w-48"
        />
      </div>

      {/* Progress */}
      {totalResidents > 0 && (
        <div className="flex items-center gap-3">
          <div className="flex-1 bg-muted rounded-full h-2">
            <div
              className="bg-emerald-700 h-2 rounded-full transition-all"
              style={{ width: `${totalResidents > 0 ? (residentsComplete / totalResidents) * 100 : 0}%` }}
            />
          </div>
          <span className="text-sm text-muted-foreground shrink-0">
            {residentsComplete}/{totalResidents} residents complete
          </span>
        </div>
      )}

      {/* Resident Cards */}
      {!passData ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        </div>
      ) : activeWindow === DUE_FILTER && (summary?.dueNow ?? 0) + (summary?.overdue ?? 0) === 0 && filtered.length > 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <CheckCircle2 className="w-10 h-10 mx-auto mb-3 text-emerald-700" />
          <p className="font-medium">Nothing due right now</p>
          <p className="text-sm mt-1">No doses are waiting in the current pass window.</p>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => setActiveWindow("all")}>Show all times</Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Pill className="w-10 h-10 mx-auto mb-3 opacity-20" />
          <p className="font-medium">No medication data</p>
          <p className="text-sm mt-1">Add medications to residents from their profile page</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((resident) => (
            <ResidentMedCard
              key={resident.leadId}
              resident={resident}
              date={date}
              activeWindow={activeWindow}
              onAdminister={setAdminTarget}
              onFollowUp={setFollowUpTarget}
              alert={alerts?.[resident.leadId]}
            />
          ))}
        </div>
      )}

      {adminTarget && (
        <AdminDialog target={adminTarget} onClose={() => setAdminTarget(null)} onReportError={() => {
          const r = passData?.find((x) => x.leadId === adminTarget.leadId);
          setErrorTarget({
            leadId: adminTarget.leadId, medicationId: adminTarget.medicationId, residentName: r?.residentName ?? "Resident",
            medLabel: `${adminTarget.medName} ${adminTarget.dose}`, date: adminTarget.date, timeWindow: TW_LABELS[adminTarget.timeWindow] ?? adminTarget.timeWindow,
          });
          setAdminTarget(null);
        }} />
      )}
      {errorTarget && <MedErrorDialog target={errorTarget} onClose={() => setErrorTarget(null)} />}
      <PrnFollowUpDialog target={followUpTarget} onClose={() => setFollowUpTarget(null)} />
    </div>
  );
}

export default function MedicationPassPage() {
  return (
    <StaffAuthGate loading={<div className="p-6"><Skeleton className="h-40 w-full" /></div>} signedOut={null}>
      <MedicationPassInner />
    </StaffAuthGate>
  );
}
