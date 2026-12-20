import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MESSAGE_MAX, VALUES, VALUE_LABELS, type ShoutoutValue } from "@/convex/shoutoutsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { VALUE_STYLE, type Board } from "../_lib/board.ts";

type Props = { locationId: Id<"locations">; team: Board["team"]; onClose: () => void };

export default function GiveDialog({ locationId, team, onClose }: Props) {
  const give = useMutation(api.shoutouts.give);
  const [toUserId, setTo] = useState<Id<"users"> | "">("");
  const [value, setValue] = useState<ShoutoutValue>("teamwork");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !!toUserId && message.trim().length > 0 && message.length <= MESSAGE_MAX;

  const submit = async () => {
    if (!toUserId) return;
    setBusy(true);
    try {
      await give({ locationId, toUserId, value, message });
      toast.success("Shout-out sent");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't send the shout-out"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Give a shout-out</DialogTitle>
          <DialogDescription>They'll get a notification, and it shows on this month's board.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Who are you thanking?</Label>
            <Select value={toUserId} onValueChange={(v) => setTo(v as Id<"users">)}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder="Pick a teammate" /></SelectTrigger>
              <SelectContent>
                {team.map((p) => (
                  <SelectItem key={p._id} value={p._id}>{p.name}{p.title ? ` · ${p.title}` : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>For</Label>
            <div className="flex flex-wrap gap-2">
              {VALUES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setValue(v)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium border transition cursor-pointer",
                    value === v ? cn(VALUE_STYLE[v], "border-transparent ring-2 ring-primary/40") : "bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  {VALUE_LABELS[v]}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shoutout-msg">What did they do?</Label>
            <Textarea
              id="shoutout-msg"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Stayed late to help me settle Mrs. Hale after her fall. Thank you!"
              rows={4}
            />
            <p className={cn("text-xs text-right tabular-nums", message.length > MESSAGE_MAX ? "text-destructive" : "text-muted-foreground")}>
              {message.length}/{MESSAGE_MAX}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={!ready || busy} className="cursor-pointer">{busy && <Spinner />}Send shout-out</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
