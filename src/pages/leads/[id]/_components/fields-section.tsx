import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { phiHints, type PhiField } from "@/convex/securityLogic.ts";
import SensitiveValue from "@/components/sensitive-value.tsx";
import { useSectionEditor } from "../_hooks/use-section-editor.ts";
import { textValues, toTextPatch, type TextKey } from "../_lib/editable-lead.ts";
import EditActions from "./edit-actions.tsx";

export type FieldDef = {
  key: TextKey;
  label: string;
  type?: "text" | "date" | "email" | "tel" | "textarea";
  placeholder?: string;
  /** Span both columns */
  wide?: boolean;
  /** A heading shown above this field to split the card into groups */
  heading?: string;
  /** Masked until revealed (each reveal is audited). Still editable as normal. */
  sensitive?: PhiField;
};

type Props = {
  lead: Doc<"leads">;
  /** Unique on the page, for the unsaved-changes warning */
  sectionKey: string;
  title: string;
  icon?: React.ElementType;
  fields: FieldDef[];
  emptyText?: string;
};

/** A read-only card of resident fields that only turns into a form after pressing Edit. */
export default function FieldsSection({ lead, sectionKey, title, icon: Icon, fields, emptyText = "Not recorded" }: Props) {
  const updateLead = useMutation(api.leads.update);
  const keys = fields.map((f) => f.key);
  const hints = phiHints(lead);
  const hasSensitive = (field: PhiField) => (field === "dob" ? !!hints.dobMasked : field === "diagnosis" ? hints.hasDiagnoses : true);
  const editor = useSectionEditor({
    key: sectionKey,
    load: () => textValues(lead, keys),
    // Hidden fields arrive blank (the server never sends them); blank means "keep what's on file"
    save: (form) => {
      const patch: Record<string, string> = toTextPatch(form);
      for (const f of fields) if (f.sensitive && !patch[f.key]) delete patch[f.key];
      return updateLead({ id: lead._id, ...patch });
    },
    successMessage: `${title} saved`,
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />} {title}
        </CardTitle>
        <EditActions
          editing={editor.editing}
          saving={editor.saving}
          dirty={editor.dirty}
          onEdit={editor.start}
          onCancel={editor.cancel}
          onSave={editor.submit}
          label={title}
        />
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `${sectionKey}-${f.key}`;
          const saved = lead[f.key];
          return (
            <div key={f.key} className={cn("space-y-1.5", (f.wide || f.type === "textarea" || f.heading) && "sm:col-span-2")}>
              {f.heading && (
                <p className="border-t pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{f.heading}</p>
              )}
              <Label htmlFor={editor.editing ? id : undefined} className="text-xs text-muted-foreground">{f.label}</Label>
              {editor.form ? (
                f.type === "textarea" ? (
                  <Textarea id={id} rows={6} value={editor.form[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
                ) : (
                  <>
                    <Input id={id} type={f.type ?? "text"} value={editor.form[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => editor.set(f.key, e.target.value)} />
                    {f.sensitive && !editor.form[f.key] && hasSensitive(f.sensitive) && (
                      <p className="text-xs text-muted-foreground">Hidden. Leave blank to keep the one on file, or enter a new one.</p>
                    )}
                  </>
                )
              ) : f.sensitive ? (
                <SensitiveValue leadId={lead._id} field={f.sensitive} hasValue={hasSensitive(f.sensitive)}
                  masked={f.sensitive === "dob" ? hints.dobMasked : undefined} asDate={f.type === "date"} className="flex" />
              ) : (
                <p className={cn("text-sm", f.type === "textarea" && "whitespace-pre-wrap")}>
                  {saved || <span className="text-muted-foreground">{emptyText}</span>}
                </p>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
