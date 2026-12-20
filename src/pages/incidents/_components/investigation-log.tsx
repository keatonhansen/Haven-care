import { useState } from "react";
import { useMutation } from "convex/react";
import { format } from "date-fns";
import { toast } from "sonner";
import { Scale, Send } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { NO_RETALIATION_NOTICE } from "@/convex/abuseReportLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const when = (iso: string) => format(new Date(iso), "MMM d, yyyy 'at' h:mm a");

/** APS report summary (abuse reports only) and the dated investigation log. */
export default function InvestigationLog({ incident, notes, locked }: {
  incident: Doc<"incidents">; notes: Doc<"incident_investigation_notes">[]; locked: boolean;
}) {
  const add = useMutation(api.incidentInvestigations.addNote);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const isAbuse = incident.incidentType === "abuse_neglect";

  const save = async () => {
    setBusy(true);
    try {
      await add({ id: incident._id as Id<"incidents">, note });
      setNote("");
    } catch (err) {
      toast.error(errorText(err, "Couldn't add the entry"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {isAbuse && (
        <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p className="font-medium">Adult Protective Services</p>
          {incident.apsReportNumber ? (
            <p className="text-muted-foreground">
              Report #{incident.apsReportNumber} · {incident.apsReportedAt ? when(incident.apsReportedAt) : ""} · by {incident.apsReporterName}
            </p>
          ) : (
            <p className="text-muted-foreground">No APS report recorded. Edit the report to add it.</p>
          )}
          {incident.lawEnforcementAgency && (
            <p className="text-muted-foreground">Law enforcement: {incident.lawEnforcementAgency} · #{incident.lawEnforcementReportNumber}</p>
          )}
          <StatusBanner tone="info" icon={Scale}>{NO_RETALIATION_NOTICE}</StatusBanner>
        </div>
      )}
      {notes.length > 0 ? (
        <ol className="space-y-2">
          {notes.map((n) => (
            <li key={n._id} className="rounded-lg border px-3 py-2">
              <p className="text-xs text-muted-foreground">{when(n.loggedAt)} · {n.authorName}</p>
              <p className="text-sm whitespace-pre-wrap break-words">{n.note}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">No entries yet. Log interviews, findings and follow-up as they happen.</p>
      )}
      {!locked && (
        <div className="space-y-2">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Interviewed night CNA; resident's account matches..." aria-label="Investigation log entry" />
          <Button size="sm" onClick={save} disabled={busy || !note.trim()} className="cursor-pointer">
            {busy ? <Spinner /> : <Send className="size-3.5" />}Add entry
          </Button>
        </div>
      )}
    </div>
  );
}
