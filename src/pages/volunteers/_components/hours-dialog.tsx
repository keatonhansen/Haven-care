import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

const QUICK = [30, 60, 90, 120, 180];

export default function HoursDialog({ volunteerId, name, onClose }: { volunteerId: Id<"volunteers">; name: string; onClose: () => void }) {
  const log = useMutation(api.volunteers.logHours);
  const today = todayLocal();
  const [day, setDay] = useState(today);
  const [hours, setHours] = useState("1");
  const [minutes, setMinutes] = useState("0");
  const [activity, setActivity] = useState("");
  const [busy, setBusy] = useState(false);
  const total = (Number(hours) || 0) * 60 + (Number(minutes) || 0);

  const submit = async () => {
    setBusy(true);
    try {
      await log({ id: volunteerId, day, minutes: Math.round(total), activity, today });
      toast.success("Hours logged");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't log the hours"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Log hours for {name}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="hday">Day</Label>
            <Input id="hday" type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Time</Label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map((m) => (
                <Button key={m} type="button" size="sm" variant={total === m ? "default" : "secondary"} className="cursor-pointer"
                  onClick={() => { setHours(String(Math.floor(m / 60))); setMinutes(String(m % 60)); }}>
                  {m < 60 ? `${m}m` : `${m / 60}h`}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input aria-label="Hours" type="number" min={0} max={12} value={hours} onChange={(e) => setHours(e.target.value)} className="w-20" />
              <span className="text-sm text-muted-foreground">hours</span>
              <Input aria-label="Minutes" type="number" min={0} max={59} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="w-20" />
              <span className="text-sm text-muted-foreground">minutes</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hact">What they did</Label>
            <Input id="hact" maxLength={120} value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="Led Thursday sing-along" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={busy || total < 5 || !day} className="cursor-pointer">{busy && <Spinner />}Log hours</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
