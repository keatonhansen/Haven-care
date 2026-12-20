import { useRef, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { CheckCheck, History, Hourglass, Inbox, Loader2, Printer, ScanLine, ShieldAlert, Upload } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import ScanDialog from "@/components/scan/scan-dialog.tsx";
import ScanAlerts from "@/components/scan/scan-alerts.tsx";
import AwaitedList from "./_components/awaited-list.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import InboxCard from "./_components/inbox-card.tsx";
import FiledList from "./_components/filed-list.tsx";
import IntakeSetupDialog from "./_components/intake-setup-dialog.tsx";
import ScanRecords from "./_components/scan-records.tsx";
import TrainingSheetDialog from "./_components/training-sheet-dialog.tsx";
import VaccineRecordDialog from "./_components/vaccine-record-dialog.tsx";
import { useIntakeStatus } from "./_hooks/use-intake-status.ts";
import { useInboxUpload } from "./_hooks/use-inbox-upload.ts";
import { draftFrom, fileArgs, isComplete, type Draft, type InboxRow } from "./_lib/inbox.ts";

function InboxInner() {
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.scanInbox.list, { locationId: homeId });
  const fileDoc = useMutation(api.scanInbox.file);
  const retry = useMutation(api.scanInbox.retry);
  const dismiss = useMutation(api.scanInbox.dismiss);
  const { upload, pending } = useInboxUpload(data?.locationId ?? null);
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [filingAll, setFilingAll] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [trainingRowId, setTrainingRowId] = useState<string | null>(null);
  const [vaccineRowId, setVaccineRowId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const intake = useIntakeStatus(data?.locationId ?? null);

  if (data === undefined) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 w-full rounded-xl" />)}</div>;
  }
  if (data === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
          <EmptyTitle>Scan inbox isn't available for your role</EmptyTitle>
          <EmptyDescription>Ask an administrator if you need to file paperwork.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  // Staff edits win over the reader's suggestion; the suggestion fills in once reading finishes
  const draftOf = (row: InboxRow) => edits[row._id] ?? draftFrom(row);
  const fileable = data.rows.filter((r) => r.status !== "reading" && !r.restricted && isComplete(draftOf(r)));
  const setBusyFor = (id: string, on: boolean) => setBusy((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  const fileOne = async (row: InboxRow, quiet = false) => {
    setBusyFor(row._id, true);
    try {
      const res = await fileDoc(fileArgs(row._id, draftOf(row)));
      if (!quiet) toast.success(`Filed ${res.label} for ${res.personName}`);
      return true;
    } catch (err) {
      toast.error(errorText(err, `Couldn't file ${row.fileName}`));
      return false;
    } finally {
      setBusyFor(row._id, false);
    }
  };

  const fileAll = async () => {
    setFilingAll(true);
    let n = 0;
    for (const row of fileable) if (await fileOne(row, true)) n++;
    setFilingAll(false);
    if (n > 0) toast.success(`Filed ${n} document${n === 1 ? "" : "s"}`);
  };

  const run = async (fn: () => Promise<unknown>, fallback: string) => {
    try { await fn(); } catch (err) { toast.error(errorText(err, fallback)); }
  };

  const noCommunity = !data.locationId;
  const locationId = data.locationId;
  const trainingRow = trainingRowId ? data.rows.find((r) => r._id === trainingRowId) : undefined;
  const vaccineRow = vaccineRowId ? data.rows.find((r) => r._id === vaccineRowId) : undefined;

  const inboxView = (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setScanning(true)} disabled={noCommunity} className="cursor-pointer"><ScanLine />Scan with camera</Button>
        <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={noCommunity} className="cursor-pointer"><Upload />Upload files</Button>
        {fileable.length > 1 && (
          <Button variant="secondary" onClick={fileAll} disabled={filingAll} className="cursor-pointer sm:ml-auto">
            {filingAll ? <Loader2 className="animate-spin" /> : <CheckCheck />}File all ready ({fileable.length})
          </Button>
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          accept="application/pdf,image/*"
          className="hidden"
          onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ""; }}
        />
      </div>

      {pending > 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Adding {pending} document{pending === 1 ? "" : "s"}…</p>
      )}

      {data.rows.length === 0 ? (
        <Empty className="rounded-xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Inbox /></EmptyMedia>
            <EmptyTitle>{noCommunity ? "Pick a community" : "Inbox is empty"}</EmptyTitle>
            <EmptyDescription>
              {noCommunity ? "Choose which community's paperwork you're filing." : "Licenses, CPR cards, background checks, TB tests, I-9s, training sign-in sheets, vaccine cards, admission paperwork and more. Scan each document separately, with all of its pages together."}
            </EmptyDescription>
          </EmptyHeader>
          {!noCommunity && (
            <EmptyContent>
              <Button size="sm" onClick={() => setScanning(true)} className="cursor-pointer"><ScanLine />Start scanning</Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {data.rows.map((row) => (
              <InboxCard
                key={row._id}
                row={row}
                draft={draftOf(row)}
                staff={data.staff}
                residents={data.residents}
                canFileStaff={data.canFileStaff}
                canRecordTraining={data.canRecordTraining}
                canRecordVaccines={data.canRecordVaccines}
                busy={busy.has(row._id)}
                onChange={(d) => setEdits((e) => ({ ...e, [row._id]: d }))}
                onFile={() => void fileOne(row)}
                onRecordTraining={() => setTrainingRowId(row._id)}
                onRecordVaccines={() => setVaccineRowId(row._id)}
                onRetry={() => void run(() => retry({ id: row._id }), "Couldn't retry")}
                onDismiss={() => void run(() => dismiss({ id: row._id }), "Couldn't remove")}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      <FiledList filed={data.filed} />
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold"><Inbox className="size-6 text-primary" />Scan Inbox</h1>
          <p className="mt-1 max-w-2xl text-pretty text-sm text-muted-foreground">
            Scan, upload, or send paperwork from the printer and fax. Each document is read to find who it belongs to and what it is. Check the match, then file it to the right staff or resident record.
          </p>
        </div>
        <CommunityPicker value={data.locationId} onChange={choose} />
      </div>

      {locationId && <ScanAlerts locationId={locationId} />}

      {locationId && intake && !intake.address && intake.canSetUp && (
        <button
          type="button"
          onClick={() => setSetupOpen(true)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-3 text-left transition-colors hover:bg-primary/10"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"><Printer className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Connect your printer and fax</p>
            <p className="text-xs text-muted-foreground">Scans and faxes land here automatically, without anyone uploading them.</p>
          </div>
        </button>
      )}

      {locationId ? (
        <Tabs defaultValue="inbox">
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="inbox" className="cursor-pointer"><Inbox />Inbox{data.rows.length > 0 ? ` (${data.rows.length})` : ""}</TabsTrigger>
              <TabsTrigger value="records" className="cursor-pointer"><History />Scans and faxes</TabsTrigger>
              <TabsTrigger value="awaited" className="cursor-pointer"><Hourglass />Waiting for</TabsTrigger>
            </TabsList>
            {intake?.address && (
              <Button size="sm" variant="ghost" onClick={() => setSetupOpen(true)} className="ml-auto cursor-pointer text-muted-foreground">
                <Printer />Printer and fax
              </Button>
            )}
          </div>
          <TabsContent value="inbox" className="pt-4">{inboxView}</TabsContent>
          <TabsContent value="records" className="pt-4"><ScanRecords locationId={locationId} /></TabsContent>
          <TabsContent value="awaited" className="pt-4">
            <AwaitedList locationId={locationId} staff={data.staff} residents={data.residents} canFileStaff={data.canFileStaff} />
          </TabsContent>
        </Tabs>
      ) : inboxView}

      {locationId && <IntakeSetupDialog open={setupOpen} onClose={() => setSetupOpen(false)} locationId={locationId} />}
      {vaccineRow && (
        <VaccineRecordDialog
          key={vaccineRow._id}
          row={vaccineRow}
          residents={data.residents}
          residentId={draftOf(vaccineRow).personKind === "resident" ? draftOf(vaccineRow).personId : null}
          onClose={() => setVaccineRowId(null)}
        />
      )}
      {trainingRow && <TrainingSheetDialog key={trainingRow._id} row={trainingRow} staff={data.staff} onClose={() => setTrainingRowId(null)} />}

      <ScanDialog
        open={scanning}
        title="Scan documents"
        label="Scan"
        continuous
        doneLabel="Add to inbox"
        onClose={() => setScanning(false)}
        onDone={(f) => void upload([f])}
      />
    </div>
  );
}

export default function ScanInboxPage() {
  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <AuthLoading><Skeleton className="h-48 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center gap-4 py-20">
          <p className="text-muted-foreground">Sign in to file scanned paperwork.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><InboxInner /></Authenticated>
    </div>
  );
}
