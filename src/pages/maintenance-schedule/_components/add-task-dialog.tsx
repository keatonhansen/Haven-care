import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { MAX_TASK_NAME, PM_GROUPS, validateCustomTask } from "@/convex/pmScheduleLogic.ts";
import type { PmGroup } from "@/convex/pmScheduleLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

export default function AddTaskDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const add = useMutation(api.pmSchedule.addCustomTask);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<PmGroup>("cus");
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const error = validateCustomTask(name, group, Number(days));

  const save = async () => {
    setBusy(true);
    try {
      await add({ locationId, name: name.trim(), group, days: Number(days) });
      toast.success("Task added to the schedule");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't add the task"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add your own task</DialogTitle>
          <DialogDescription>It joins the schedule for everyone at this community.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pm-name">Task</Label>
            <Input id="pm-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_TASK_NAME} placeholder="Check courtyard fountain pump" autoFocus />
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="space-y-1.5">
              <Label>Group</Label>
              <Select value={group} onValueChange={(g) => setGroup(g as PmGroup)}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>{PM_GROUPS.map((g) => <SelectItem key={g.key} value={g.key}>{g.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pm-days">Every (days)</Label>
              <Input id="pm-days" type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
          </div>
          {name.trim() && error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={save} className="cursor-pointer">{busy && <Spinner />}Add task</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
