import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Download, Pill, Send, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_PATIENT_ID_LENGTH, ORDER_COLUMNS } from "@/convex/pharmacyLinkLogic.ts";
import ExternalIdList from "@/components/external-id-list.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { downloadCsv } from "@/lib/download-csv.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import MedListCheck from "./med-list-check.tsx";

/** Hand-off with the community's pharmacy until a live connection exists. */
export default function PharmacyConnection({ locationId }: { locationId?: Id<"locations"> }) {
  const data = useQuery(api.pharmacyLink.setup, { locationId });
  const exportOrders = useMutation(api.pharmacyLink.exportOrders);
  const savePatientId = useMutation(api.pharmacyLink.setPatientId);
  const [busy, setBusy] = useState<"new" | "all" | null>(null);

  if (data === undefined) return <Skeleton className="h-72 w-full rounded-xl" />;
  if (data === null) return null;

  const run = async (includeSent: boolean) => {
    setBusy(includeSent ? "all" : "new");
    try {
      const res = await exportOrders({ locationId: data.locationId, includeSent });
      if (res.count === 0) {
        toast.info("No orders waiting on the pharmacy");
        return;
      }
      downloadCsv(res.fileName, res.rows, ORDER_COLUMNS);
      const what = `${res.count} order${res.count === 1 ? "" : "s"}`;
      if (res.missingIds > 0) toast.warning(`Downloaded ${what}. ${res.missingIds} ${res.missingIds === 1 ? "has" : "have"} no pharmacy patient ID, so name and birth date were used.`);
      else toast.success(`Downloaded ${what}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't build the order sheet"));
    } finally {
      setBusy(null);
    }
  };

  const linked = data.residents.filter((r) => r.externalId).length;
  const pharmacy = data.vendorName ?? "the pharmacy";

  return (
    <div className="space-y-4">
      {!data.vendorName ? (
        <div className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
          <Pill className="size-4 shrink-0 mt-0.5 text-primary" />
          <p>
            Which pharmacy does {data.locationName} use? Add it on{" "}
            <Link to="/settings/integrations" className="font-medium text-primary underline-offset-2 hover:underline">Software Connections</Link>{" "}
            to track setup. The tools below work with any pharmacy in the meantime.
          </p>
        </div>
      ) : data.connectionOff ? (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <p>The {data.vendorName} connection is turned off. These tools still work, but check with your nurse before sending.</p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><Send className="size-4 text-primary" /> Order sheet for {pharmacy}</CardTitle>
          <CardDescription>
            Download matched orders waiting to be filled as a spreadsheet to upload, email or fax to the pharmacy. Orders are marked as sent so the next sheet only has new ones.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <span><span className="font-semibold tabular-nums">{data.unsentOrders}</span> new</span>
            <span className="text-muted-foreground"><span className="tabular-nums">{data.sentOrders}</span> already sent, waiting to be filled</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run(false)} disabled={busy !== null || data.unsentOrders === 0} className="cursor-pointer">
              {busy === "new" ? <Spinner /> : <Download className="size-4" />} New orders
            </Button>
            <Button variant="secondary" onClick={() => run(true)} disabled={busy !== null || data.unsentOrders + data.sentOrders === 0} className="cursor-pointer">
              {busy === "all" ? <Spinner /> : <Download className="size-4" />} All waiting orders
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Every sheet and med list check is recorded in the Audit Log and the Software Connections sync log.</p>
        </CardContent>
      </Card>

      <MedListCheck locationId={data.locationId} />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2"><Users className="size-4 text-primary" /> Pharmacy patient IDs</CardTitle>
            <span className="text-xs text-muted-foreground">{linked} of {data.residents.length} linked</span>
          </div>
          <CardDescription>Enter each resident&apos;s patient ID from the pharmacy so order sheets and med lists match the right person.</CardDescription>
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
