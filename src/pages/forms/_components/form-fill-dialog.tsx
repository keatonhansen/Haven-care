import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { toast } from "sonner";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { parseFields, CATEGORY_LABELS, CATEGORY_COLORS } from "../_lib/form-types.ts";
import type { FormField } from "../_lib/form-types.ts";
import { cn } from "@/lib/utils.ts";

type Props = {
  form: Doc<"custom_forms">;
  open: boolean;
  onClose: () => void;
  preselectedLeadId?: Id<"leads">;
};

export default function FormFillDialog({ form, open, onClose, preselectedLeadId }: Props) {
  const submitForm = useMutation(api.customForms.submitForm);
  const leads = useQuery(api.leads.list, {});

  const fields = parseFields(form.fields);
  const [answers, setAnswers] = useState<Record<string, string | string[] | boolean>>({});
  const [notes, setNotes] = useState("");
  const [leadId, setLeadId] = useState<Id<"leads"> | undefined>(preselectedLeadId);
  const [saving, setSaving] = useState(false);

  const setAnswer = (fieldId: string, value: string | string[] | boolean) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
  };

  const toggleMultiOption = (fieldId: string, option: string) => {
    const current = (answers[fieldId] as string[] | undefined) ?? [];
    const next = current.includes(option)
      ? current.filter((o) => o !== option)
      : [...current, option];
    setAnswer(fieldId, next);
  };

  const handleSubmit = async () => {
    // Validate required
    for (const field of fields) {
      if (!field.required) continue;
      const val = answers[field.id];
      if (field.type === "checkbox") continue; // checkboxes not required
      if (!val || (typeof val === "string" && !val.trim()) || (Array.isArray(val) && val.length === 0)) {
        toast.error(`"${field.label}" is required`);
        return;
      }
    }
    setSaving(true);
    try {
      await submitForm({
        formId: form._id,
        leadId,
        answers: JSON.stringify(answers),
        notes: notes.trim() || undefined,
      });
      toast.success("Form submitted successfully");
      onClose();
      setAnswers({});
      setNotes("");
    } catch {
      toast.error("Failed to submit form");
    } finally {
      setSaving(false);
    }
  };

  const activeResidents = leads?.filter(
    (l) => l.stage === "moved_in" || l.stage === "approved"
  ) ?? [];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b shrink-0">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <DialogTitle className="text-lg">{form.title}</DialogTitle>
              {form.description && (
                <p className="text-sm text-muted-foreground mt-1">{form.description}</p>
              )}
            </div>
            <Badge className={cn("text-xs shrink-0", CATEGORY_COLORS[form.category])}>
              {CATEGORY_LABELS[form.category]}
            </Badge>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Resident selector */}
          <div className="space-y-1.5">
            <Label className="text-sm">Resident (optional)</Label>
            <Select
              value={leadId ?? "none"}
              onValueChange={(v) => setLeadId(v === "none" ? undefined : v as Id<"leads">)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a resident..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— No resident —</SelectItem>
                {activeResidents.map((l) => (
                  <SelectItem key={l._id} value={l._id}>
                    {l.firstName} {l.lastName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Form fields */}
          {fields.map((field) => (
            <FieldInput
              key={field.id}
              field={field}
              value={answers[field.id]}
              onChange={(val) => setAnswer(field.id, val)}
              onToggleMulti={(opt) => toggleMultiOption(field.id, opt)}
            />
          ))}

          {/* Notes */}
          <div className="space-y-1.5">
            <Label className="text-sm">Submission Notes (optional)</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any additional notes about this submission..."
              rows={2}
            />
          </div>
        </div>

        <DialogFooter className="px-6 py-4 border-t shrink-0">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? "Submitting..." : "Submit Form"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Field Input ──────────────────────────────────────────────────────────────

type FieldInputProps = {
  field: FormField;
  value: string | string[] | boolean | undefined;
  onChange: (val: string | string[] | boolean) => void;
  onToggleMulti: (option: string) => void;
};

function FieldInput({ field, value, onChange, onToggleMulti }: FieldInputProps) {
  const labelEl = (
    <Label className="text-sm">
      {field.label}
      {field.required && <span className="text-red-700 ml-0.5">*</span>}
    </Label>
  );

  if (field.type === "checkbox") {
    return (
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id={`field-${field.id}`}
          checked={!!value}
          onChange={(e) => onChange(e.target.checked)}
          className="cursor-pointer w-4 h-4"
        />
        <label htmlFor={`field-${field.id}`} className="text-sm cursor-pointer">
          {field.label}
        </label>
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <div className="space-y-1.5">
        {labelEl}
        <Textarea
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          rows={3}
        />
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <div className="space-y-1.5">
        {labelEl}
        <Select value={(value as string) ?? "none"} onValueChange={(v) => onChange(v === "none" ? "" : v)}>
          <SelectTrigger>
            <SelectValue placeholder={field.placeholder || "Select..."} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">— Select —</SelectItem>
            {(field.options ?? []).map((opt) => (
              <SelectItem key={opt} value={opt}>{opt}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (field.type === "multiselect") {
    const selected = (value as string[]) ?? [];
    return (
      <div className="space-y-1.5">
        {labelEl}
        <div className="flex flex-wrap gap-2">
          {(field.options ?? []).map((opt) => (
            <button
              key={opt}
              onClick={() => onToggleMulti(opt)}
              className={cn(
                "px-3 py-1.5 rounded-full border text-sm cursor-pointer transition-colors",
                selected.includes(opt)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "hover:bg-accent",
              )}
            >
              {opt}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (field.type === "date") {
    return (
      <div className="space-y-1.5">
        {labelEl}
        <Input
          type="date"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }

  // text / number
  return (
    <div className="space-y-1.5">
      {labelEl}
      <Input
        type={field.type === "number" ? "number" : "text"}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
      />
    </div>
  );
}
