import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { cn } from "@/lib/utils.ts";

const ISSUE_TYPES = [
  { value: "general", label: "General repair" },
  { value: "plumbing", label: "Plumbing / leak" },
  { value: "electrical", label: "Lights / outlets" },
  { value: "hvac", label: "Heat / AC" },
] as const;
type IssueType = (typeof ISSUE_TYPES)[number]["value"];

type Props = { open: boolean; onClose: () => void; leadId: Id<"leads">; unitLabel: string };

/** Lets a housekeeper report a maintenance problem; it becomes a work order. */
export default function FlagIssueDialog({ open, onClose, leadId, unitLabel }: Props) {
  const createWorkOrder = useMutation(api.workOrders.create);
  const navigate = useNavigate();
  const [type, setType] = useState<IssueType>("general");
  const [urgent, setUrgent] = useState(false);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    setType("general");
    setUrgent(false);
    setDescription("");
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    try {
      await createWorkOrder({
        leadId,
        orderType: type,
        priority: urgent ? "urgent" : "normal",
        description: `Reported by housekeeping: ${description.trim()}`,
      });
      toast.success("Maintenance has been notified", {
        action: { label: "View", onClick: () => navigate("/work-orders") },
      });
      close();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't create the work order");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Flag a maintenance issue</DialogTitle>
          <DialogDescription>
            {unitLabel}. This creates a <Link to="/work-orders" className="underline">work order</Link> for maintenance.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {ISSUE_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setType(t.value)}
              className={cn(
                "rounded-lg border px-3 py-3 text-sm text-left cursor-pointer transition-colors",
                type === t.value ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="issue-desc">What's wrong?</Label>
          <Textarea
            id="issue-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Bathroom sink is dripping and the cabinet floor is wet"
          />
        </div>
        <button
          type="button"
          onClick={() => setUrgent((u) => !u)}
          className={cn(
            "w-full rounded-lg border px-3 py-3 text-sm text-left cursor-pointer transition-colors",
            urgent ? "border-destructive bg-destructive/10 text-destructive font-medium" : "hover:bg-muted",
          )}
        >
          {urgent ? "Urgent: safety risk or resident affected now" : "Mark as urgent"}
        </button>
        <DialogFooter>
          <Button variant="ghost" onClick={close} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={!description.trim() || busy} className="cursor-pointer">
            {busy ? "Sending..." : "Send to maintenance"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
