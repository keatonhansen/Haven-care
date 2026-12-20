import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

/** "Significant change" opt-in shared by vitals and care charting. Logs it with a 24-hr family notice timer. */
export default function SignificantChangeToggle({ checked, onChange, note, onNoteChange, hint }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Optional description box; omit when the form already has a note field */
  note?: string;
  onNoteChange?: (v: string) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <Checkbox id="sig-change" checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
        <Label htmlFor="sig-change" className="flex-col items-start gap-0.5 font-normal cursor-pointer">
          <span className="font-medium">Significant change in condition</span>
          <span className="text-xs text-muted-foreground">
            Logs it on the resident's change log, starts the 24-hour family notice timer and opens a reassessment task.{hint ? ` ${hint}` : ""}
          </span>
        </Label>
      </div>
      {checked && onNoteChange && (
        <Textarea rows={2} value={note ?? ""} onChange={(e) => onNoteChange(e.target.value)} aria-label="Describe the change"
          placeholder="New confusion and BP 168/98, up from baseline 130/80" />
      )}
    </div>
  );
}
