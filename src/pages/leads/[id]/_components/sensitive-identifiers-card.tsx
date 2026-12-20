import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { maskedValue, normalizeSsn, primaryDiagnosis } from "@/convex/securityLogic.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import SensitiveValue from "@/components/sensitive-value.tsx";

function SsnEditor({ lead, hasSsn, onDone }: { lead: Doc<"leads">; hasSsn: boolean; onDone: () => void }) {
  const setSsn = useMutation(api.security.setSsn);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (ssn: string | null) => {
    if (ssn !== null && !normalizeSsn(ssn)) return void toast.error("Enter a valid 9-digit Social Security number");
    setSaving(true);
    try {
      await setSsn({ leadId: lead._id, ssn });
      toast.success(ssn === null ? "Social Security number removed" : "Social Security number saved");
      onDone();
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string" ? (e.data as { message: string }).message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5 flex-1 min-w-44">
        <Label htmlFor="ssn-input" className="text-xs text-muted-foreground">{hasSsn ? "New number" : "Social Security number"}</Label>
        <Input id="ssn-input" type="password" autoComplete="off" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="123-45-6789" />
      </div>
      <Button size="sm" onClick={() => void save(value)} disabled={saving} className="h-9 cursor-pointer">{saving && <Spinner />}Save</Button>
      {hasSsn && <Button size="sm" variant="ghost" onClick={() => void save(null)} disabled={saving} className="h-9 cursor-pointer">Remove</Button>}
      <Button size="sm" variant="ghost" onClick={onDone} className="h-9 cursor-pointer">Cancel</Button>
    </div>
  );
}

/** SSN, full date of birth and primary diagnosis, hidden until someone asks to see them (each look is audited). */
export default function SensitiveIdentifiersCard({ lead }: { lead: Doc<"leads"> }) {
  const status = useQuery(api.security.identifierStatus, { leadId: lead._id });
  const [editingSsn, setEditingSsn] = useState(false);
  if (status === undefined) return <Skeleton className="h-36 w-full" />;
  if (status === null) return null;

  const rows = [
    { key: "ssn", label: "Social Security number", node: <SensitiveValue leadId={lead._id} field="ssn" hasValue={status.hasSsn} /> },
    { key: "dob", label: "Date of birth", node: <SensitiveValue leadId={lead._id} field="dob" hasValue={!!lead.dateOfBirth} masked={maskedValue("dob", lead.dateOfBirth)} asDate /> },
    { key: "dx", label: "Primary diagnosis", node: <SensitiveValue leadId={lead._id} field="diagnosis" hasValue={!!primaryDiagnosis(lead.diagnoses)} /> },
  ];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="size-4 text-muted-foreground" />Sensitive identifiers</CardTitle>
        <CardDescription className="text-xs">Hidden by default. Each time someone shows one, it's recorded in the audit log.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.map((r) => (
          <div key={r.key} className="space-y-0.5">
            <p className="text-xs text-muted-foreground">{r.label}</p>
            {r.node}
          </div>
        ))}
        {status.canEdit && (
          editingSsn
            ? <SsnEditor lead={lead} hasSsn={status.hasSsn} onDone={() => setEditingSsn(false)} />
            : <Button size="sm" variant="ghost" onClick={() => setEditingSsn(true)} className="-ml-2 cursor-pointer">{status.hasSsn ? "Change SSN" : "Add SSN"}</Button>
        )}
      </CardContent>
    </Card>
  );
}
