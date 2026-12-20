import { useRecordAccessLog } from "@/hooks/use-record-access-log.ts";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { AlertTriangle, FileDown, PenLine, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  ASSESSMENT_TYPES, CREDENTIALS, CRITERIA, STATE_AREAS, TYPE_I_MAX_DEPENDENT_ADLS, areasComplete, dependentAdlCount,
  exceedsTypeIDependency, missingForSigning, type AssessmentDraft, type Credential,
} from "@/convex/stateAssessmentLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { printStateAssessment, type FullAssessment } from "../../_lib/state-assessment-print.ts";
import Choice from "./choice.tsx";
import AssessmentSections from "./sections.tsx";
import { runPdf } from "@/lib/pdf.ts";
import { StatusBanner } from "@/components/status-badge.tsx";

const draftOf = (a: FullAssessment): AssessmentDraft => ({
  assessmentType: a.assessmentType,
  assessmentDate: a.assessmentDate,
  levels: a.levels,
  narratives: a.narratives,
  continence: a.continence,
  medicationLevel: a.medicationLevel,
  familyWaiverOnFile: a.familyWaiverOnFile,
  nursingTasks: a.nursingTasks,
  sideRail: a.sideRail,
  sideRailCognitiveOk: a.sideRailCognitiveOk,
  sideRailEntrapmentChecked: a.sideRailEntrapmentChecked,
  weightLbs: a.weightLbs,
  criteria: a.criteria,
});

function SignPanel({ draft, setDraft, missing, canSign, defaultName, busy, onSign }: {
  draft: AssessmentDraft; setDraft: (d: AssessmentDraft) => void; missing: string[]; canSign: boolean;
  defaultName: string; busy: boolean; onSign: (name: string, credential: Credential) => void;
}) {
  const [name, setName] = useState(defaultName);
  const [credential, setCredential] = useState<Credential>("RN");
  const [attest, setAttest] = useState(false);
  const [dlbc, setDlbc] = useState(false);
  const typeIOver = exceedsTypeIDependency(draft);
  const ready = missing.length === 0 && attest && dlbc && !typeIOver && name.trim().length > 0;

  return (
    <section className="space-y-3 rounded-xl border-2 border-primary/30 bg-accent/30 p-4">
      <h3 className="text-sm font-semibold">Admission criteria and signature</h3>
      <Choice label="Criteria" options={{ type_i: "Type I", type_ii: "Type II" }} value={draft.criteria}
        onChange={(v) => setDraft({ ...draft, criteria: v })} />
      {draft.criteria && <p className="text-sm">To the best of my knowledge this resident {CRITERIA[draft.criteria].toLowerCase()}.</p>}
      {typeIOver && (
        <StatusBanner tone="critical">
          <span className="font-medium">Doesn't fit Type I.</span> {dependentAdlCount(draft.levels)} ADLs are scored Dependent; Type I allows {TYPE_I_MAX_DEPENDENT_ADLS} at most. Choose Type II or review the ADL scores.
        </StatusBanner>
      )}
      {missing.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="w-3.5 h-3.5" />Complete before signing</p>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {canSign ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <div className="space-y-1.5">
              <Label htmlFor="signer">Full name</Label>
              <Input id="signer" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Smith" />
            </div>
            <div className="space-y-1.5">
              <Label>Credential</Label>
              <Select value={credential} onValueChange={(v) => setCredential(v as Credential)}>
                <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(CREDENTIALS) as Credential[]).map((c) => <SelectItem key={c} value={c}>{c} · {CREDENTIALS[c]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="attest" checked={attest} onCheckedChange={(v) => setAttest(v === true)} className="mt-0.5" />
            <Label htmlFor="attest" className="font-normal leading-snug cursor-pointer">
              I am a licensed health care professional, I completed this assessment, and it reflects the resident's current status.
            </Label>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="dlbc" checked={dlbc} onCheckedChange={(v) => setDlbc(v === true)} className="mt-0.5" />
            <Label htmlFor="dlbc" className="font-normal leading-snug cursor-pointer">
              This resident meets DLBC admission and level-of-care criteria for this facility.
            </Label>
          </div>
          <Button onClick={() => onSign(name, credential)} disabled={!ready || busy} className="cursor-pointer">
            {busy ? <Spinner /> : <PenLine className="w-4 h-4" />}Sign assessment
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">A nurse or clinical director signs this assessment.</p>
      )}
    </section>
  );
}

function Editor({ initial, canEdit, canSign, signerName, onClose }: {
  initial: FullAssessment; canEdit: boolean; canSign: boolean; signerName: string; onClose: () => void;
}) {
  const logAccess = useRecordAccessLog();
  const save = useMutation(api.stateAssessments.saveDraft);
  const sign = useMutation(api.stateAssessments.sign);
  const remove = useMutation(api.stateAssessments.removeDraft);
  const [draft, setDraftState] = useState<AssessmentDraft>(() => draftOf(initial));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "sign" | "delete" | null>(null);
  const signed = initial.status === "signed";
  const locked = signed || !canEdit;
  const missing = missingForSigning(draft);
  const done = areasComplete(draft);

  const setDraft = (d: AssessmentDraft) => { setDraftState(d); setDirty(true); };

  const persist = async () => {
    await save({ id: initial._id, ...draft });
    setDirty(false);
  };

  const run = async (kind: "save" | "sign" | "delete", fn: () => Promise<void>) => {
    setBusy(kind);
    try { await fn(); } catch (err) { toast.error(errorText(err, "Couldn't save the assessment")); } finally { setBusy(null); }
  };

  return (
    <>
      <DialogHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <DialogTitle>Utah resident assessment</DialogTitle>
          <Badge variant={signed ? "default" : "secondary"}>{signed ? "Signed" : "Draft"}</Badge>
        </div>
        <DialogDescription>
          {initial.residentName} · {ASSESSMENT_TYPES[initial.assessmentType]} · R432-270-12
        </DialogDescription>
        <div className="flex items-center gap-3">
          <Progress value={(done / STATE_AREAS.length) * 100} className="h-2 flex-1" aria-label="State areas complete" />
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">{done} of {STATE_AREAS.length} areas</span>
        </div>
      </DialogHeader>

      <div className="space-y-1.5 max-w-48">
        <Label htmlFor="a-date">Assessment date</Label>
        <Input id="a-date" type="date" value={draft.assessmentDate} disabled={locked} onChange={(e) => setDraft({ ...draft, assessmentDate: e.target.value })} />
      </div>

      <AssessmentSections draft={draft} onChange={setDraft} disabled={locked} />

      {signed ? (
        <section className="rounded-xl border p-4 text-sm space-y-1">
          <p className="font-medium">To the best of my knowledge this resident {initial.criteria ? CRITERIA[initial.criteria].toLowerCase() : "meets admission criteria"}.</p>
          {initial.dlbcAttest && <p>Meets DLBC admission and level-of-care criteria.</p>}
          <p className="text-muted-foreground">
            Signed by {initial.signerName}, {initial.signerCredential} on {initial.signedAt ? new Date(initial.signedAt).toLocaleString() : ""}
          </p>
          {initial.nextDueDate && (
            <p className="text-muted-foreground">Next assessment due {new Date(`${initial.nextDueDate}T12:00:00`).toLocaleDateString()}</p>
          )}
        </section>
      ) : canEdit ? (
        <SignPanel
          draft={draft} setDraft={setDraft} missing={missing} canSign={canSign} defaultName={signerName} busy={busy === "sign"}
          onSign={(name, credential) => run("sign", async () => {
            if (dirty) await persist();
            const { nextDue } = await sign({ id: initial._id, signerName: name, signerCredential: credential, attest: true, dlbcAttest: true });
            toast.success(`Assessment signed. Next one due ${new Date(`${nextDue}T12:00:00`).toLocaleDateString()}`);
            onClose();
          })}
        />
      ) : null}

      <div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center gap-2 border-t bg-background px-6 py-3">
        {!signed && canEdit && (
          <Button variant="ghost" size="sm" disabled={!!busy} className="text-destructive cursor-pointer"
            onClick={() => run("delete", async () => { await remove({ id: initial._id }); toast.success("Draft deleted"); onClose(); })}>
            <Trash2 className="w-4 h-4" />Delete draft
          </Button>
        )}
        <Button variant="ghost" size="sm" className="cursor-pointer" onClick={() => { logAccess({ kind: "print", leadId: initial.leadId, what: "State assessment (PDF)" }); void runPdf(() => printStateAssessment({ ...initial, ...draft, missing })); }}>
          <FileDown className="w-4 h-4" />Print
        </Button>
        <div className="flex-1" />
        <Button variant="secondary" onClick={onClose} className="cursor-pointer">Close</Button>
        {!locked && (
          <Button disabled={!dirty || !!busy} className="cursor-pointer"
            onClick={() => run("save", async () => { await persist(); toast.success("Draft saved"); })}>
            {busy === "save" && <Spinner />}Save draft
          </Button>
        )}
      </div>
    </>
  );
}

export default function AssessmentEditor({ id, canEdit, canSign, signerName, onClose }: {
  id: Id<"state_assessments">; canEdit: boolean; canSign: boolean; signerName: string; onClose: () => void;
}) {
  const row = useQuery(api.stateAssessments.get, { id });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto space-y-4">
        {row === undefined ? (
          <div className="space-y-3"><Skeleton className="h-8 w-1/2" />{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
        ) : row === null ? (
          <DialogHeader><DialogTitle>Assessment not found</DialogTitle><DialogDescription>It may have been deleted.</DialogDescription></DialogHeader>
        ) : (
          <Editor key={row._id + row.status} initial={row} canEdit={canEdit} canSign={canSign} signerName={signerName} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
