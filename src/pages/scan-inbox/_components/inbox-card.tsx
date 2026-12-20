import { useQuery } from "convex/react";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, GraduationCap, Loader2, RotateCcw, Sparkles, Syringe, Trash2, UserRound, UsersRound } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { PersonKind } from "@/convex/scanInboxLogic.ts";
import { KIND_LABELS } from "@/convex/trainingLogic.ts";
import { VACCINE_LABELS } from "@/convex/residentVaccineLogic.ts";
import { displayDate } from "@/lib/day.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import { groupTargets, isComplete, isTrainingDraft, isVaccineDraft, showsCertFields, targetsFor, type Draft, type InboxRow, type Person } from "../_lib/inbox.ts";
import SourceBadge from "./source-badge.tsx";

type Props = {
  row: InboxRow;
  draft: Draft;
  staff: Person[];
  residents: Person[];
  canFileStaff: boolean;
  canRecordTraining: boolean;
  canRecordVaccines: boolean;
  busy: boolean;
  onChange: (d: Draft) => void;
  onFile: () => void;
  onRecordTraining: () => void;
  onRecordVaccines: () => void;
  onRetry: () => void;
  onDismiss: () => void;
};

/** What the reader found on a training sign-in sheet, with the step to confirm it. */
function TrainingSummary({ row, canRecord, onRecord, onNotTraining }: { row: InboxRow; canRecord: boolean; onRecord: () => void; onNotTraining: () => void }) {
  const t = row.training;
  const names = t?.attendees ?? [];
  const matched = names.filter((a) => a.userId).length;
  const details = [t?.title, t?.date && displayDate(t.date), t?.hours && `${t.hours} hr`, t?.trainerName && `led by ${t.trainerName}`].filter(Boolean);
  return (
    <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
      <div className="flex items-start gap-2">
        <GraduationCap className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">{t?.kind ? KIND_LABELS[t.kind] : "Training"}{details.length > 0 ? `: ${details.join(" · ")}` : ""}</p>
          <p className="text-xs text-muted-foreground">
            {names.length === 0 ? "No names were read from the sheet." : `${names.length} name${names.length === 1 ? "" : "s"} read, ${matched} matched to staff`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onNotTraining} className="h-7 cursor-pointer text-xs text-muted-foreground">Not a training sheet</Button>
        {canRecord ? (
          <Button size="sm" onClick={onRecord} className="cursor-pointer"><GraduationCap />Review and record</Button>
        ) : <span className="text-xs text-muted-foreground">An administrator, nursing or clinical manager will record this.</span>}
      </div>
    </div>
  );
}

/** The doses the reader found on a vaccine card, with the step to confirm them. */
function VaccineSummary({ row, residentName, canRecord, onRecord, onNotVaccine }: { row: InboxRow; residentName: string | null; canRecord: boolean; onRecord: () => void; onNotVaccine: () => void }) {
  const doses = row.vaccines ?? [];
  const kinds = [...new Set(doses.map((d) => VACCINE_LABELS[d.vaccine]))];
  return (
    <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
      <div className="flex items-start gap-2">
        <Syringe className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">Vaccine record{residentName ? ` for ${residentName}` : ""}</p>
          <p className="text-xs text-muted-foreground">
            {doses.length === 0 ? "No doses were read. You can add them by hand." : `${doses.length} dose${doses.length === 1 ? "" : "s"} read: ${kinds.join(", ")}`}
          </p>
          {!residentName && <p className="mt-1 text-xs text-amber-900 bg-amber-50 rounded-md px-2 py-1">Couldn't match the resident. Pick them when you review.</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onNotVaccine} className="h-7 cursor-pointer text-xs text-muted-foreground">Not a vaccine record</Button>
        {canRecord ? (
          <Button size="sm" onClick={onRecord} className="cursor-pointer"><Syringe />Review and record</Button>
        ) : <span className="text-xs text-muted-foreground">Nursing, clinical or a med tech will record this.</span>}
      </div>
    </div>
  );
}

function KindToggle({ value, canFileStaff, onChange }: { value: PersonKind | null; canFileStaff: boolean; onChange: (k: PersonKind) => void }) {
  const options: { kind: PersonKind; label: string; icon: typeof UserRound }[] = [
    ...(canFileStaff ? [{ kind: "staff" as const, label: "Staff", icon: UsersRound }] : []),
    { kind: "resident", label: "Resident", icon: UserRound },
  ];
  return (
    <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
      {options.map(({ kind, label, icon: Icon }) => (
        <button
          key={kind}
          type="button"
          onClick={() => onChange(kind)}
          className={cn(
            "flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
            value === kind ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />{label}
        </button>
      ))}
    </div>
  );
}

/** Warns when filing will replace a copy already on the record. */
function ReplaceNote({ draft }: { draft: Draft }) {
  const ready = isComplete(draft);
  const existing = useQuery(api.scanInbox.onFile, ready ? {
    target: draft.target ?? "",
    userId: draft.personKind === "staff" ? (draft.personId as Id<"users">) : undefined,
    leadId: draft.personKind === "resident" ? (draft.personId as Id<"leads">) : undefined,
  } : "skip");
  if (!existing?.replaces) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs text-amber-900 bg-amber-50 rounded-md px-2 py-1">
      <AlertTriangle className="size-3.5 shrink-0" />
      Replaces the copy on file{existing.fileName ? ` (${existing.fileName})` : ""}
    </p>
  );
}

export default function InboxCard({ row, draft, staff, residents, canFileStaff, canRecordTraining, canRecordVaccines, busy, onChange, onFile, onRecordTraining, onRecordVaccines, onRetry, onDismiss }: Props) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const people = draft.personKind === "staff" ? staff : draft.personKind === "resident" ? residents : [];
  const s = row.suggestion;
  const unmatchedName = s?.personName && !draft.personId ? s.personName : null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
      className="rounded-xl border bg-card p-4 space-y-3"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileText className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium">{row.fileName}</p>
            {row.fileUrl && (
              <a href={row.fileUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground" title="Open document">
                <ExternalLink className="size-3.5" />
              </a>
            )}
            {row.source !== "app" && <SourceBadge source={row.source} />}
          </div>
          {row.source !== "app" && row.sender && <p className="truncate text-xs text-muted-foreground">From {row.sender}</p>}
          {row.status === "ready" && s && (
            <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground">
              <Sparkles className="mt-0.5 size-3 shrink-0 text-primary" />
              <span className="text-pretty">{[s.documentKind, s.personName && `for ${s.personName}`].filter(Boolean).join(" ") || "Couldn't tell what this is"}{s.summary ? `. ${s.summary}` : ""}</span>
            </p>
          )}
          {row.status === "reading" && <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Reading the document…</p>}
          {row.status === "failed" && <p className="mt-0.5 text-xs text-destructive">{row.error ?? "Couldn't read this document"}. You can still file it by hand.</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          {row.status === "failed" && (
            <Button size="icon" variant="ghost" onClick={onRetry} className="size-8 cursor-pointer" title="Read again"><RotateCcw className="size-4" /></Button>
          )}
          <Button size="icon" variant="ghost" onClick={onDismiss} disabled={busy} className="size-8 cursor-pointer text-muted-foreground hover:text-destructive" title="Remove from inbox">
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {row.restricted ? (
        <p className="text-xs text-muted-foreground">This looks like staff paperwork. An administrator, nursing or scheduling will file it.</p>
      ) : row.status !== "reading" && isTrainingDraft(draft) ? (
        <TrainingSummary
          row={row}
          canRecord={canRecordTraining}
          onRecord={onRecordTraining}
          onNotTraining={() => set({ target: null, personKind: canFileStaff ? "staff" : "resident", personId: null })}
        />
      ) : row.status !== "reading" && isVaccineDraft(draft) ? (
        <VaccineSummary
          row={row}
          residentName={residents.find((p) => p._id === draft.personId)?.name ?? null}
          canRecord={canRecordVaccines}
          onRecord={onRecordVaccines}
          onNotVaccine={() => set({ target: null })}
        />
      ) : row.status !== "reading" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[auto_1fr_1fr] sm:items-end">
            <div className="space-y-1.5">
              <Label className="text-xs">Who is it for</Label>
              <KindToggle value={draft.personKind} canFileStaff={canFileStaff} onChange={(k) => k !== draft.personKind && set({ personKind: k, personId: null, target: null })} />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{draft.personKind === "staff" ? "Staff member" : "Resident"}</Label>
              <Select value={draft.personId ?? undefined} onValueChange={(id) => set({ personId: id })} disabled={!draft.personKind}>
                <SelectTrigger className={cn("w-full cursor-pointer", !draft.personId && "text-muted-foreground")}>
                  <SelectValue placeholder={draft.personKind ? "Pick a person" : "Pick staff or resident first"} />
                </SelectTrigger>
                <SelectContent>{people.map((p) => <SelectItem key={p._id} value={p._id}>{p.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">File as</Label>
              <Select value={draft.target ?? undefined} onValueChange={(t) => set({ target: t })} disabled={!draft.personKind}>
                <SelectTrigger className={cn("w-full cursor-pointer", !draft.target && "text-muted-foreground")}><SelectValue placeholder="Pick a document type" /></SelectTrigger>
                <SelectContent>
                  {groupTargets(targetsFor(draft.personKind, { training: canRecordTraining, vaccines: canRecordVaccines })).map(([group, items]) => (
                    <SelectGroup key={group}>
                      <SelectLabel>{group}</SelectLabel>
                      {items.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {unmatchedName && (
            <p className="text-xs text-amber-900 bg-amber-50 rounded-md px-2 py-1">
              No one on file matches "{unmatchedName}". Pick the right person, or add them first.
            </p>
          )}

          {showsCertFields(draft.target) && (
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
              <div className="space-y-1.5"><Label className="text-xs">Issued</Label><Input type="date" value={draft.issuedDate} onChange={(e) => set({ issuedDate: e.target.value })} /></div>
              <div className="space-y-1.5"><Label className="text-xs">Expires</Label><Input type="date" value={draft.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} /></div>
              <div className="space-y-1.5"><Label className="text-xs">Number</Label><Input value={draft.certNumber} onChange={(e) => set({ certNumber: e.target.value })} placeholder="CNA-123456" /></div>
              <div className="space-y-1.5"><Label className="text-xs">Issued by</Label><Input value={draft.issuingBody} onChange={(e) => set({ issuingBody: e.target.value })} placeholder="American Heart Association" /></div>
            </div>
          )}

          <ReplaceNote draft={draft} />

          <div className="flex items-center justify-between gap-2">
            {isComplete(draft) ? (
              <Badge variant="secondary" className="gap-1"><CheckCircle2 className="size-3 text-emerald-700" />Ready to file</Badge>
            ) : <span className="text-xs text-muted-foreground">Pick who it's for and what it is</span>}
            <Button size="sm" onClick={onFile} disabled={!isComplete(draft) || busy} className="cursor-pointer">
              {busy && <Loader2 className="animate-spin" />}File it
            </Button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
