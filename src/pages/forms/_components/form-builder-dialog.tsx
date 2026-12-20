import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { toast } from "sonner";
import { Plus, Trash2, GripVertical, ChevronUp, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import {
  type FormField,
  type FieldType,
  FIELD_TYPE_LABELS,
  parseFields,
  generateFieldId,
} from "../_lib/form-types.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  existing?: Doc<"custom_forms"> | null;
};

const FIELD_TYPES: FieldType[] = ["text", "textarea", "number", "select", "multiselect", "checkbox", "date"];

const CATEGORIES = [
  { value: "intake", label: "Intake" },
  { value: "assessment", label: "Assessment" },
  { value: "satisfaction", label: "Satisfaction Survey" },
  { value: "incident", label: "Incident" },
  { value: "other", label: "Other" },
] as const;

export default function FormBuilderDialog({ open, onClose, existing }: Props) {
  const createForm = useMutation(api.customForms.create);
  const updateForm = useMutation(api.customForms.update);

  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [category, setCategory] = useState<string>(existing?.category ?? "other");
  const [fields, setFields] = useState<FormField[]>(() =>
    existing ? parseFields(existing.fields) : []
  );
  const [saving, setSaving] = useState(false);

  // Reset state when dialog opens/closes or existing changes
  const handleOpen = (v: boolean) => {
    if (v) {
      setTitle(existing?.title ?? "");
      setDescription(existing?.description ?? "");
      setCategory(existing?.category ?? "other");
      setFields(existing ? parseFields(existing.fields) : []);
    }
    if (!v) onClose();
  };

  const addField = (type: FieldType) => {
    setFields((prev) => [
      ...prev,
      {
        id: generateFieldId(),
        type,
        label: "",
        required: false,
        placeholder: "",
        options: type === "select" || type === "multiselect" ? ["Option 1"] : undefined,
      },
    ]);
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
  };

  const moveField = (id: string, dir: -1 | 1) => {
    setFields((prev) => {
      const idx = prev.findIndex((f) => f.id === id);
      if (idx < 0) return prev;
      const next = [...prev];
      const swapIdx = idx + dir;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      return next;
    });
  };

  const handleSave = async () => {
    if (!title.trim()) { toast.error("Form title is required"); return; }
    if (fields.length === 0) { toast.error("Add at least one field"); return; }
    const emptyLabel = fields.find((f) => !f.label.trim());
    if (emptyLabel) { toast.error("All fields need a label"); return; }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        category: category as "intake" | "assessment" | "satisfaction" | "incident" | "other",
        fields: JSON.stringify(fields),
      };
      if (existing) {
        await updateForm({ id: existing._id, ...payload });
        toast.success("Form updated");
      } else {
        await createForm(payload);
        toast.success("Form created");
      }
      onClose();
    } catch {
      toast.error("Failed to save form");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b shrink-0">
          <DialogTitle>{existing ? "Edit Form" : "Create New Form"}</DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
          {/* Meta */}
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2 space-y-1.5">
              <Label>Form Title <span className="text-red-700">*</span></Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. New Resident Intake Form"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional description"
              />
            </div>
          </div>

          {/* Fields */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold">Form Fields ({fields.length})</Label>
            </div>

            {fields.length === 0 && (
              <div className="border-2 border-dashed rounded-lg p-6 text-center text-sm text-muted-foreground">
                No fields yet — add one below
              </div>
            )}

            <div className="space-y-3">
              {fields.map((field, idx) => (
                <FieldEditor
                  key={field.id}
                  field={field}
                  isFirst={idx === 0}
                  isLast={idx === fields.length - 1}
                  onChange={(patch) => updateField(field.id, patch)}
                  onRemove={() => removeField(field.id)}
                  onMove={(dir) => moveField(field.id, dir)}
                />
              ))}
            </div>

            {/* Add field buttons */}
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Add Field</Label>
              <div className="flex flex-wrap gap-2">
                {FIELD_TYPES.map((type) => (
                  <Button
                    key={type}
                    variant="secondary"
                    size="sm"
                    className="text-xs h-7 cursor-pointer"
                    onClick={() => addField(type)}
                  >
                    <Plus className="w-3 h-3 mr-1" />
                    {FIELD_TYPE_LABELS[type]}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="px-6 py-4 border-t shrink-0">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : existing ? "Save Changes" : "Create Form"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Field Editor ─────────────────────────────────────────────────────────────

type FieldEditorProps = {
  field: FormField;
  isFirst: boolean;
  isLast: boolean;
  onChange: (patch: Partial<FormField>) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
};

function FieldEditor({ field, isFirst, isLast, onChange, onRemove, onMove }: FieldEditorProps) {
  const [optionInput, setOptionInput] = useState("");

  const addOption = () => {
    const val = optionInput.trim();
    if (!val) return;
    onChange({ options: [...(field.options ?? []), val] });
    setOptionInput("");
  };

  const removeOption = (opt: string) => {
    onChange({ options: (field.options ?? []).filter((o) => o !== opt) });
  };

  return (
    <div className="border rounded-lg p-4 space-y-3 bg-muted/20">
      <div className="flex items-center gap-2">
        <GripVertical className="w-4 h-4 text-muted-foreground shrink-0" />
        <Badge variant="outline" className="text-xs shrink-0">{FIELD_TYPE_LABELS[field.type]}</Badge>
        <div className="flex-1" />
        <button
          onClick={() => onMove(-1)}
          disabled={isFirst}
          className={cn("p-1 rounded hover:bg-accent cursor-pointer", isFirst && "opacity-30")}
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onMove(1)}
          disabled={isLast}
          className={cn("p-1 rounded hover:bg-accent cursor-pointer", isLast && "opacity-30")}
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        <button onClick={onRemove} className="p-1 rounded hover:bg-red-100 text-red-700 cursor-pointer">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Label *</Label>
          <Input
            value={field.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder="Field label"
            className="h-8 text-sm"
          />
        </div>
        {field.type !== "checkbox" && (
          <div className="space-y-1">
            <Label className="text-xs">Placeholder</Label>
            <Input
              value={field.placeholder ?? ""}
              onChange={(e) => onChange({ placeholder: e.target.value })}
              placeholder="Optional hint"
              className="h-8 text-sm"
            />
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id={`req-${field.id}`}
          checked={field.required}
          onChange={(e) => onChange({ required: e.target.checked })}
          className="cursor-pointer"
        />
        <label htmlFor={`req-${field.id}`} className="text-xs text-muted-foreground cursor-pointer">
          Required field
        </label>
      </div>

      {(field.type === "select" || field.type === "multiselect") && (
        <div className="space-y-2">
          <Label className="text-xs">Options</Label>
          <div className="flex flex-wrap gap-1.5">
            {(field.options ?? []).map((opt) => (
              <span key={opt} className="flex items-center gap-1 text-xs bg-accent rounded px-2 py-0.5">
                {opt}
                <button onClick={() => removeOption(opt)} className="hover:text-red-500 cursor-pointer">×</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={optionInput}
              onChange={(e) => setOptionInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOption(); } }}
              placeholder="Add option..."
              className="h-7 text-xs flex-1"
            />
            <Button variant="secondary" size="sm" className="h-7 text-xs" onClick={addOption}>Add</Button>
          </div>
        </div>
      )}
    </div>
  );
}
