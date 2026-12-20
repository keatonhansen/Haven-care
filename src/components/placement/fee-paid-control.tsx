import { useMutation } from "convex/react";
import { toast } from "sonner";
import { CircleCheck, Undo2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { displayDate, localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Props = { leadId: Id<"leads">; paidOn: string | null; owed: boolean; canEdit: boolean };

/** "Fee owed · Mark paid" or "Fee paid May 3 · Undo" for one move-in. Shows nothing when no fee applies. */
export default function FeePaidControl({ leadId, paidOn, owed, canEdit }: Props) {
  const setPaid = useMutation(api.placementAgencies.setFeePaid);
  const run = async (value: string | null) => {
    try {
      await setPaid({ leadId, paidOn: value });
      toast.success(value ? "Referral fee marked paid" : "Marked unpaid");
    } catch (e) {
      toast.error(errorText(e, "Couldn't update the fee"));
    }
  };

  if (paidOn) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-green-800">
        <CircleCheck className="size-3.5" /> Fee paid {displayDate(paidOn)}
        {canEdit && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs cursor-pointer" onClick={() => run(null)} aria-label="Mark fee unpaid">
            <Undo2 className="size-3" />
          </Button>
        )}
      </span>
    );
  }
  if (!owed) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">Fee owed</span>
      {canEdit && (
        <Button size="sm" variant="secondary" className="h-6 px-2 text-xs cursor-pointer" onClick={() => run(localToday())}>
          Mark paid
        </Button>
      )}
    </span>
  );
}
