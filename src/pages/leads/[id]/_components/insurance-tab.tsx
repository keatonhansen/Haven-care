import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { CreditCard } from "lucide-react";
import EditActions from "./edit-actions.tsx";
import { useSectionEditor } from "../_hooks/use-section-editor.ts";

type Lead = Doc<"leads">;

const KEYS = ["insurancePrimary", "insurancePrimaryId", "insuranceSecondary", "insuranceSecondaryId", "medicaidNumber", "medicareNumber", "insuranceInfo"] as const;
type Key = (typeof KEYS)[number];
type Form = Record<Key, string>;

const GROUPS: { title: string; icon?: boolean; fields: { key: Key; label: string; placeholder: string; long?: boolean }[] }[] = [
  { title: "Primary Insurance", icon: true, fields: [
    { key: "insurancePrimary", label: "Carrier / Plan Name", placeholder: "Blue Cross Blue Shield" },
    { key: "insurancePrimaryId", label: "Member ID", placeholder: "XYZ123456" },
  ] },
  { title: "Secondary Insurance", icon: true, fields: [
    { key: "insuranceSecondary", label: "Carrier / Plan Name", placeholder: "Aetna" },
    { key: "insuranceSecondaryId", label: "Member ID", placeholder: "ABC789012" },
  ] },
  { title: "Government Benefits", fields: [
    { key: "medicareNumber", label: "Medicare Number", placeholder: "1EG4-TE5-MK72" },
    { key: "medicaidNumber", label: "Medicaid Number", placeholder: "123456789" },
  ] },
  { title: "Additional Notes", fields: [
    { key: "insuranceInfo", label: "Insurance Notes", placeholder: "Any additional billing or insurance notes...", long: true },
  ] },
];

export default function InsuranceTab({ lead }: { lead: Lead }) {
  const updateInsurance = useMutation(api.residentProfile.updateInsurance);
  const editor = useSectionEditor<Form>({
    key: "insurance",
    load: () => Object.fromEntries(KEYS.map((k) => [k, lead[k] ?? ""])) as Form,
    save: (form) => updateInsurance({ leadId: lead._id, ...Object.fromEntries(KEYS.map((k) => [k, form[k].trim() || undefined])) }),
    successMessage: "Insurance information saved",
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Insurance &amp; Benefits</h3>
        <EditActions
          editing={editor.editing} saving={editor.saving} dirty={editor.dirty}
          onEdit={editor.start} onCancel={editor.cancel} onSave={editor.submit} label="insurance"
        />
      </div>

      {GROUPS.map((g) => (
        <Card key={g.title}>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">{g.icon && <CreditCard className="size-4" />} {g.title}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {g.fields.map((f) => (
              <div key={f.key} className={f.long ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
                <Label htmlFor={editor.editing ? `ins-${f.key}` : undefined} className="text-xs text-muted-foreground">{f.label}</Label>
                {editor.form ? (
                  f.long ? (
                    <Textarea id={`ins-${f.key}`} rows={3} value={editor.form[f.key]} placeholder={f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
                  ) : (
                    <Input id={`ins-${f.key}`} value={editor.form[f.key]} placeholder={f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
                  )
                ) : (
                  <p className="text-sm whitespace-pre-wrap">{lead[f.key] || <span className="text-muted-foreground">Not recorded</span>}</p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
