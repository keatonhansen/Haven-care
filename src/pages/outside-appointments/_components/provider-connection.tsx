import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Download, FileText, Stethoscope, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_PATIENT_ID_LENGTH } from "@/convex/pharmacyLinkLogic.ts";
import { SUMMARY_COLUMNS } from "@/convex/providerLinkLogic.ts";
import ExternalIdList from "@/components/external-id-list.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { downloadCsv } from "@/lib/download-csv.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ScheduleImport from "./schedule-import.tsx";

/** Hand-off with outside doctors, home health and hospice until a live connection exists. */
export default function ProviderConnection({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.providerLink.setup, { locationId });
  const exportSummary = useMutation(api.providerLink.exportSummary);
  const savePatientId = useMutation(api.providerLink.setPatientId);
  const [who, setWho] = useState<string>("all");
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-72 w-full rounded-xl" />;
  if (data === null) {
    return <p className="text-sm text-muted-foreground">The provider connection is available to nursing, clinical, med tech and admin staff.</p>;
  }

  const download = async () => {
    setBusy(true);
    try {
      const picked = data.residents.find((r) => r.leadId === who);
      const res = await exportSummary({ locationId: data.locationId, leadIds: picked ? [picked.leadId] : undefined });
      if (res.count === 0) {
        toast.info("No current residents to include");
        return;
      }
      downloadCsv(res.fileName, res.rows, SUMMARY_COLUMNS);
      const what = `${res.count} resident${res.count === 1 ? "" : "s"}`;
      if (res.missingIds > 0) toast.warning(`Downloaded ${what}. ${res.missingIds} ${res.missingIds === 1 ? "has" : "have"} no provider patient ID, so the provider will match by name and birth date.`);
      else toast.success(`Downloaded ${what}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't build the summary"));
    } finally {
      setBusy(false);
    }
  };

  const linked = data.residents.filter((r) => r.externalId).length;
  const provider = data.vendorName ?? "the provider";

  return (
    <div className="space-y-4">
      {!data.vendorName ? (
        <div className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
          <Stethoscope className="size-4 shrink-0 mt-0.5 text-primary" />
          <p>
            Which provider software does {data.locationName} work with? Add it on{" "}
            <Link to="/settings/integrations" className="font-medium text-primary underline-offset-2 hover:underline">Software Connections</Link>{" "}
            to track setup. The tools below work with any doctor office, home health or hospice in the meantime.
          </p>
        </div>
      ) : data.connectionOff ? (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <p>The {data.vendorName} connection is turned off. These tools still work, but check with your nurse before sharing records.</p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><FileText className="size-4 text-primary" /> Resident summary for {provider}</CardTitle>
          <CardDescription>
            A spreadsheet with each resident&apos;s code status, allergies, diagnoses, active medications, insurance and contacts, to upload, email or fax to a doctor, home health or hospice. Only send it to providers with a signed business associate agreement.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger className="w-full sm:w-64 cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All current residents ({data.residents.length})</SelectItem>
                {data.residents.map((r) => (
                  <SelectItem key={r.leadId} value={r.leadId}>{r.name}{r.unitNumber ? ` · Unit ${r.unitNumber}` : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={download} disabled={busy || data.residents.length === 0} className="cursor-pointer">
              {busy ? <Spinner /> : <Download className="size-4" />} Download summary
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Every summary and schedule import is recorded in the Audit Log and the Software Connections sync log.</p>
        </CardContent>
      </Card>

      <ScheduleImport locationId={data.locationId} visitsOn={data.visitsOn} />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2"><Users className="size-4 text-primary" /> Provider patient IDs</CardTitle>
            <span className="text-xs text-muted-foreground">{linked} of {data.residents.length} linked</span>
          </div>
          <CardDescription>Enter each resident&apos;s chart or patient number from the provider so summaries and schedules match the right person.</CardDescription>
        </CardHeader>
        <CardContent>
          <ExternalIdList
            residents={data.residents}
            placeholder="Patient ID"
            maxLength={MAX_PATIENT_ID_LENGTH}
            onSave={(leadId, externalId) => savePatientId({ locationId: data.locationId, leadId, externalId })}
          />
        </CardContent>
      </Card>
    </div>
  );
}
