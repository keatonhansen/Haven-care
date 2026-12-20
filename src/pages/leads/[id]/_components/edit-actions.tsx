import { Edit2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

type Props = {
  editing: boolean;
  saving: boolean;
  dirty: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  /** Hide the Edit button for people who can only view this section */
  canEdit?: boolean;
  label?: string;
};

/** The Edit / Cancel / Save trio every profile section uses, so editing is always an explicit choice. */
export default function EditActions({ editing, saving, dirty, onEdit, onCancel, onSave, canEdit = true, label }: Props) {
  if (!editing) {
    if (!canEdit) return null;
    return (
      <Button variant="secondary" size="sm" onClick={onEdit} className="cursor-pointer" aria-label={label ? `Edit ${label}` : "Edit"}>
        <Edit2 className="size-3.5" /> Edit
      </Button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {dirty && <span className="hidden text-xs font-medium text-amber-900 sm:inline">Unsaved changes</span>}
      <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving} className="cursor-pointer">
        <X className="size-3.5" /> Cancel
      </Button>
      <Button size="sm" onClick={onSave} disabled={saving} className="cursor-pointer">
        {saving ? <Spinner className="size-3.5" /> : <Save className="size-3.5" />} {saving ? "Saving..." : "Save"}
      </Button>
    </div>
  );
}
