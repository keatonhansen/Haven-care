import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { AlertTriangle, CheckCircle2, FileUp, ListChecks } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { parseMedList } from "../_lib/parse-med-list.ts";

type Result = FunctionReturnType<typeof api.pharmacyLink.checkMedList> & { fileName: string; skipped: string[] };

function Diff({ tone, label, items }: { tone: "add" | "remove" | "dose"; label: string; items: string[] }) {
  if (items.length === 0) return null;
  const color = tone === "add" ? "text-amber-700" : tone === "remove" ? "text-red-700" : "text-blue-700";
  return (
    <div className="text-xs">
      <p className={`font-medium ${color}`}>{label}</p>
      <ul className="list-disc pl-4 text-muted-foreground">{items.map((i) => <li key={i} className="break-words">{i}</li>)}</ul>
    </div>
  );
}

/** Upload the pharmacy's active med list and see where it and the eMAR disagree. */
export default function MedListCheck({ locationId }: { locationId: Id<"locations"> }) {
  const check = useMutation(api.pharmacyLink.checkMedList);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await parseMedList(file);
      if (!parsed.ok) {
        toast.error(parsed.message);
        return;
      }
      const res = await check({ locationId, rows: parsed.rows });
      setResult({ ...res, fileName: file.name, skipped: parsed.skipped });
    } catch (e) {
      toast.error(errorText(e, "Couldn't check the medication list"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><ListChecks className="size-4 text-primary" /> Check the pharmacy&apos;s med list</CardTitle>
        <CardDescription>
          Download the active medication list from the pharmacy&apos;s portal as a CSV and upload it here. Each resident&apos;s eMAR is compared and any differences are listed. Nothing on the eMAR is changed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <input ref={input} type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        <Button onClick={() => input.current?.click()} disabled={busy} className="cursor-pointer">
          {busy ? <Spinner /> : <FileUp className="size-4" />} Upload med list
        </Button>

        {result && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="truncate max-w-full">{result.fileName}</span>
              <span>{plural(result.matchedRows, "medication")} matched to residents</span>
              {result.notOnList > 0 && <span>{plural(result.notOnList, "resident")} not on this list</span>}
            </div>

            {result.differences === 0 && result.unmatched.length === 0 ? (
              <p className="flex items-center gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
                <CheckCircle2 className="size-4 shrink-0" /> The pharmacy list matches the eMAR for every resident on it.
              </p>
            ) : (
              <div className="rounded-lg border divide-y">
                {result.residents.map((r) => (
                  <div key={r.leadId} className="p-3 space-y-2">
                    <Link to={`/leads/${r.leadId}`} className="text-sm font-medium hover:underline underline-offset-2 cursor-pointer">{r.name}</Link>
                    <Diff tone="add" label="At the pharmacy, not on the eMAR" items={r.notOnEmar.map((m) => `${m.medication} ${m.dose}`.trim())} />
                    <Diff tone="remove" label="On the eMAR, not at the pharmacy" items={r.notAtPharmacy.map((m) => `${m.medication} ${m.dose}`.trim())} />
                    <Diff tone="dose" label="Different strength" items={r.doseDiffers.map((m) => `${m.medication}: eMAR ${m.emarDose}, pharmacy ${m.pharmacyDose}`)} />
                  </div>
                ))}
                {result.unmatched.length > 0 && (
                  <div className="p-3 space-y-1">
                    <p className="text-sm font-medium flex items-center gap-1.5"><AlertTriangle className="size-3.5 text-amber-700" /> Rows that didn&apos;t match a resident</p>
                    <p className="text-xs text-muted-foreground">Add the pharmacy patient ID below, or check the name spelling.</p>
                    <ul className="text-xs text-muted-foreground list-disc pl-4 max-h-40 overflow-y-auto">
                      {result.unmatched.map((u) => (
                        <li key={u.record} className="break-words">Record {u.record}: {u.name || "No name"}{u.patientId ? ` (ID ${u.patientId})` : ""}, {u.medication}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            {result.skipped.length > 0 && <p className="text-xs text-muted-foreground">{plural(result.skipped.length, "row")} skipped: {result.skipped.slice(0, 3).join("; ")}{result.skipped.length > 3 ? "..." : ""}</p>}
            <p className="text-xs text-muted-foreground">Have a nurse review differences and update the eMAR through a physician order where needed.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
