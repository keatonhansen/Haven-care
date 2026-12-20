import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HandHelping } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { MED_ASSIST_KEYS, MED_ASSIST_LEVELS, type MedAssistLevel } from "@/convex/medAssistLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";

/** Badge used on Medical and Med Pass. Amber when not set or the family waiver is missing. */
export function MedAssistBadge({ level, waiverOnFile }: { level: MedAssistLevel | null | undefined; waiverOnFile: boolean }) {
  if (!level) return <StatusBadge tone="warning" icon={HandHelping}>Med assist level not set</StatusBadge>;
  if (level === "family" && !waiverOnFile) return <StatusBadge tone="critical" icon={HandHelping}>Family-designated · waiver missing</StatusBadge>;
  return <StatusBadge tone="info" icon={HandHelping}>{MED_ASSIST_LEVELS[level].label}</StatusBadge>;
}

/** Required Utah medication assistance level for one resident. */
export default function MedAssistCard({ lead }: { lead: Doc<"leads"> }) {
  const setLevel = useMutation(api.medAssist.setLevel);
  const { can } = usePermissions();
  const canEdit = can("med_oversight", "manage");
  const [editing, setEditing] = useState(false);
  const [level, setLevelState] = useState<MedAssistLevel | undefined>(lead.medAssistanceLevel);
  const [waiver, setWaiver] = useState(!!lead.familyWaiverOnFile);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!level) return;
    setBusy(true);
    try {
      await setLevel({ leadId: lead._id, level, familyWaiverOnFile: waiver });
      toast.success("Medication assistance level saved");
      setEditing(false);
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm"><HandHelping className="size-4" />Medication assistance level</CardTitle>
        {canEdit && !editing && <Button size="sm" variant="ghost" onClick={() => setEditing(true)} className="cursor-pointer">Edit</Button>}
      </CardHeader>
      <CardContent className="space-y-3">
        {!editing ? (
          <div className="space-y-1">
            <MedAssistBadge level={lead.medAssistanceLevel} waiverOnFile={!!lead.familyWaiverOnFile} />
            <p className="text-xs text-muted-foreground">
              {lead.medAssistanceLevel ? MED_ASSIST_LEVELS[lead.medAssistanceLevel].detail : "Required. Sets how staff chart doses on the eMAR."}
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              {MED_ASSIST_KEYS.map((k) => (
                <button key={k} type="button" onClick={() => setLevelState(k)} aria-pressed={level === k}
                  className={cn("rounded-lg border p-3 text-left cursor-pointer", level === k ? "border-primary bg-accent" : "hover:bg-muted")}>
                  <p className="text-sm font-medium">{MED_ASSIST_LEVELS[k].label}</p>
                  <p className="text-xs text-muted-foreground">{MED_ASSIST_LEVELS[k].detail}</p>
                </button>
              ))}
            </div>
            {level === "family" && (
              <div className="flex items-center gap-2">
                <Checkbox id="waiver" checked={waiver} onCheckedChange={(v) => setWaiver(v === true)} />
                <Label htmlFor="waiver" className="font-normal cursor-pointer">Signed family waiver is on file</Label>
              </div>
            )}
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)} className="cursor-pointer">Cancel</Button>
              <Button size="sm" onClick={save} disabled={!level || busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
