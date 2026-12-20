import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import ShiftCarePlan from "@/components/care-plan/shift-care-plan.tsx";

type Props = { open: boolean; onClose: () => void; leadId: Id<"leads">; residentName: string };

/** Nurses edit a resident's shift care plan right from the charting board. */
export default function TaskSetupDialog({ open, onClose, leadId, residentName }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Shift care plan</DialogTitle>
          <DialogDescription>{residentName}. Active items show on the caregiver checklist for their shift.</DialogDescription>
        </DialogHeader>
        <ShiftCarePlan leadId={leadId} canEdit />
      </DialogContent>
    </Dialog>
  );
}
