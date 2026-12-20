import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarPlus, CheckCircle2, FileUp } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { ImportStatus } from "@/convex/providerLink.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { parseSchedule, type ScheduleRow } from "../_lib/parse-schedule.ts";

type Result = FunctionReturnType<typeof api.providerLink.importSchedule>;
type Preview = { fileName: string; rows: ScheduleRow[]; skipped: string[]; result: Result; committed: boolean };

const STATUS: Record<ImportStatus, { label: string; tone: string }> = {
  new: { label: "New", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  duplicate: { label: "Already booked", tone: "bg-muted text-muted-foreground" },
  past: { label: "Past", tone: "bg-muted text-muted-foreground" },
  unmatched: { label: "No match", tone: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  invalid: { label: "Can't read", tone: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

/** Upload a provider's appointment schedule, preview what matches, then book the new visits. */
export default function ScheduleImport({ locationId, visitsOn }: { locationId: Id<"locations">; visitsOn: boolean }) {
  const run = useMutation(api.providerLink.importSchedule);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await parseSchedule(file);
      if (!parsed.ok) {
        toast.error(parsed.message);
        return;
      }
      const result = await run({ locationId, rows: parsed.rows, commit: false });
      setPreview({ fileName: file.name, rows: parsed.rows, skipped: parsed.skipped, result, committed: false });
    } catch (e) {
      toast.error(errorText(e, "Couldn't read the schedule"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const commit = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await run({ locationId, rows: preview.rows, commit: true });
      setPreview({ ...preview, result, committed: true });
      toast.success(result.created ? `Added ${result.created} appointment${result.created === 1 ? "" : "s"}` : "Nothing new to add");
    } catch (e) {
      toast.error(errorText(e, "Couldn't add the appointments"));
    } finally {
      setBusy(false);
    }
  };

  const counts = preview?.result.counts;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><CalendarPlus className="size-4 text-primary" /> Import the provider&apos;s schedule</CardTitle>
        <CardDescription>
          Save the provider&apos;s upcoming appointments as a CSV (date, time, patient, and optionally provider, type, reason and location) and upload it here.
          You&apos;ll see a preview first. New visits are added to the calendar; rides aren&apos;t booked automatically.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!visitsOn ? (
          <p className="text-sm text-muted-foreground">Outside Appointments is turned off for this community, so schedules can&apos;t be imported.</p>
        ) : (
          <>
            <input ref={input} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <div className="flex flex-wrap gap-2">
              <Button variant={preview && !preview.committed ? "secondary" : "default"} onClick={() => input.current?.click()} disabled={busy} className="cursor-pointer">
                {busy && !preview ? <Spinner /> : <FileUp className="size-4" />} Upload schedule
              </Button>
              {preview && !preview.committed && (counts?.new ?? 0) > 0 && (
                <Button onClick={commit} disabled={busy} className="cursor-pointer">
                  {busy ? <Spinner /> : <CalendarPlus className="size-4" />} Add {counts?.new} appointment{counts?.new === 1 ? "" : "s"}
                </Button>
              )}
            </div>
          </>
        )}

        {preview && counts && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="truncate max-w-full">{preview.fileName}</span>
              <span>{counts.new} new</span>
              <span>{counts.duplicate} already booked</span>
              {counts.unmatched > 0 && <span>{counts.unmatched} not matched</span>}
              {counts.past > 0 && <span>{counts.past} in the past</span>}
              {counts.invalid > 0 && <span>{counts.invalid} unreadable</span>}
            </div>
            {preview.committed && (
              <p className="flex items-center gap-2 rounded-md bg-emerald-50 dark:bg-emerald-950/40 p-3 text-sm text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="size-4 shrink-0" /> {preview.result.created} added to the calendar. Book rides from each visit.
              </p>
            )}
            <div className="rounded-lg border divide-y max-h-96 overflow-y-auto">
              {preview.result.rows.map((r) => (
                <div key={r.record} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium shrink-0", STATUS[r.status].tone)}>
                    {preview.committed && r.status === "new" ? "Added" : STATUS[r.status].label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{r.residentName ?? <span className="text-muted-foreground">Record {r.record}</span>}</p>
                    <p className="text-xs text-muted-foreground break-words">
                      {r.startTime ? format(new Date(r.startTime), "EEE, MMM d · h:mm a") : null}
                      {r.startTime && r.providerName ? " · " : null}
                      {r.providerName}
                      {r.status !== "new" ? ` · ${r.message}` : null}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            {counts.unmatched > 0 && <p className="text-xs text-muted-foreground">Add provider patient IDs below, or check the name spelling, then upload again.</p>}
            {preview.skipped.length > 0 && (
              <p className="text-xs text-muted-foreground">{plural(preview.skipped.length, "row")} skipped: {preview.skipped.slice(0, 3).join("; ")}{preview.skipped.length > 3 ? "..." : ""}</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
