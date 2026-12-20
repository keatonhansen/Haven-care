import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { toast } from "sonner";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";

type LostReason = NonNullable<Doc<"leads">["lostReason"]>;

const LOST_REASON_OPTIONS: { value: LostReason; label: string }[] = [
  { value: "chose_competitor", label: "Chose a Competitor" },
  { value: "cost", label: "Cost" },
  { value: "passed_away", label: "Passed Away" },
  { value: "chose_home_care", label: "Chose Home Care" },
  { value: "not_ready", label: "Not Ready Yet" },
  { value: "unresponsive", label: "Unresponsive" },
  { value: "other", label: "Other" },
];

interface Props {
  leadId: Id<"leads">;
  open: boolean;
  onClose: () => void;
}

export default function MarkLostDialog({ leadId, open, onClose }: Props) {
  const markLost = useMutation(api.leads.markLost);
  const [reason, setReason] = useState<LostReason>("chose_competitor");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await markLost({ id: leadId, lostReason: reason, lostNotes: notes || undefined });
      toast.success("Lead marked as lost");
      setNotes("");
      onClose();
    } catch {
      toast.error("Failed to mark lead as lost");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mark Lead as Lost</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Reason</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as LostReason)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {LOST_REASON_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Textarea rows={3} placeholder="Any additional context..." value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button variant="destructive" onClick={handleSubmit} disabled={saving} className="cursor-pointer">
            {saving ? "Saving..." : "Mark as Lost"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
