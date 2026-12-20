import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Stethoscope } from "lucide-react";
import { allergyStatus, listAllergies } from "@/convex/allergyLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import CodeStatusCard from "./code-status/code-status-card.tsx";
import MedAssistCard from "./med-assist-card.tsx";
import ResidentLabsCard from "./resident-labs-card.tsx";
import CarePartnersCard from "./care-partners-card.tsx";
import EditActions from "./edit-actions.tsx";
import { NotRecordedChip } from "@/components/safety-chips.tsx";
import SensitiveValue from "@/components/sensitive-value.tsx";
import { phiHints } from "@/convex/securityLogic.ts";
import { useSectionEditor } from "../_hooks/use-section-editor.ts";

type Lead = Doc<"leads">;

const KEYS = ["diagnoses", "medications", "allergies", "hospitalPreference", "primaryPhysician", "homeHealthAgency", "hospiceAgency"] as const;
type Key = (typeof KEYS)[number];
type Form = Record<Key, string>;

const FIELDS: { key: Key; label: string; placeholder: string; long?: boolean; card: "care" | "dx" }[] = [
  { key: "primaryPhysician", label: "Primary Physician", placeholder: "Dr. Jane Smith", card: "care" },
  { key: "hospitalPreference", label: "Hospital Preference", placeholder: "St. George Regional", card: "care" },
  { key: "homeHealthAgency", label: "Home Health", placeholder: "Agency name, (435) 555-1234", card: "care" },
  { key: "hospiceAgency", label: "Hospice", placeholder: "Agency name, (435) 555-1234", card: "care" },
  { key: "diagnoses", label: "Diagnoses / Medical Conditions", placeholder: "e.g. Dementia, Type 2 Diabetes, Hypertension...", long: true, card: "dx" },
  { key: "medications", label: "Current Medications (from intake)", placeholder: "List current medications, dosages...", long: true, card: "dx" },
  { key: "allergies", label: "Allergies", placeholder: "e.g. Penicillin, Latex, Shellfish, or NKDA", card: "dx" },
];

function AllergyValue({ raw }: { raw: string | undefined }) {
  const status = allergyStatus(raw);
  if (status === "not_recorded") return <NotRecordedChip field="allergies" />;
  if (status === "nkda") return <StatusBadge tone="info">NKDA</StatusBadge>;
  return <StatusBadge tone="critical" className="whitespace-normal">{listAllergies(raw).join(", ")}</StatusBadge>;
}

export default function MedicalTab({ lead }: { lead: Lead }) {
  const updateMedical = useMutation(api.residentProfile.updateMedical);
  const editor = useSectionEditor<Form>({
    key: "medical",
    load: () => Object.fromEntries(KEYS.map((k) => [k, lead[k] ?? ""])) as Form,
    // Blank boxes clear the field rather than saving an empty string.
    // Diagnoses never reach the browser (they are hidden PHI), so a blank diagnoses box means "keep what's on file".
    save: (form) =>
      updateMedical({
        leadId: lead._id,
        ...Object.fromEntries(
          KEYS.filter((k) => !(k === "diagnoses" && !form[k].trim() && phiHints(lead).hasDiagnoses)).map((k) => [k, form[k].trim() || undefined]),
        ),
      }),
    successMessage: "Medical information saved",
  });

  const field = (f: (typeof FIELDS)[number]) => (
    <div key={f.key} className={f.long || f.key === "allergies" ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
      <Label htmlFor={editor.editing ? `medical-${f.key}` : undefined} className="text-xs text-muted-foreground">{f.label}</Label>
      {editor.form ? (
        f.long ? (
          <Textarea id={`medical-${f.key}`} rows={3} value={editor.form[f.key]} placeholder={f.key === "diagnoses" && phiHints(lead).hasDiagnoses ? "Hidden. Leave blank to keep the one on file, or enter a new one." : f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
        ) : (
          <Input id={`medical-${f.key}`} value={editor.form[f.key]} placeholder={f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
        )
      ) : f.key === "allergies" ? (
        <div><AllergyValue raw={lead.allergies} /></div>
      ) : f.key === "diagnoses" ? (
        // Diagnoses stay hidden until asked for; each look is audited
        <SensitiveValue leadId={lead._id} field="diagnosis" hasValue={phiHints(lead).hasDiagnoses} className="flex" />
      ) : (
        <p className="text-sm whitespace-pre-wrap">{lead[f.key] || <span className="text-muted-foreground">Not recorded</span>}</p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <CodeStatusCard leadId={lead._id} />

      <MedAssistCard lead={lead} />

      <ResidentLabsCard leadId={lead._id} />

      <CarePartnersCard lead={lead} />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm"><Stethoscope className="size-4" /> Medical history &amp; primary care</CardTitle>
          <EditActions
            editing={editor.editing} saving={editor.saving} dirty={editor.dirty}
            onEdit={editor.start} onCancel={editor.cancel} onSave={editor.submit} label="medical information"
          />
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{FIELDS.filter((f) => f.card === "care").map(field)}</div>
          <div className="grid grid-cols-1 gap-4 border-t pt-4 sm:grid-cols-2">{FIELDS.filter((f) => f.card === "dx").map(field)}</div>
        </CardContent>
      </Card>
    </div>
  );
}
