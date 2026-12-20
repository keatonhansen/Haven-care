import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS } from "@/convex/councilLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import type { Meeting } from "../_lib/council.ts";

/** Record which residents came, other attendees, and the meeting minutes. */
export default function MinutesDialog({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const residents = useQuery(api.visitorLog.residentOptions, { locationId: meeting.locationId });
  const record = useMutation(api.council.recordMinutes);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(meeting.attendeeLeadIds));
  const [search, setSearch] = useState("");
  const [otherAttendees, setOthers] = useState(meeting.otherAttendees ?? "");
  const [minutes, setMinutes] = useState(meeting.minutes ?? "");
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (residents ?? []).filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [residents, search]);

  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const save = async () => {
    setBusy(true);
    try {
      await record({
        id: meeting._id,
        today: todayLocal(),
        attendeeLeadIds: [...picked] as Id<"leads">[],
        otherAttendees: otherAttendees || undefined,
        minutes: minutes || undefined,
      });
      toast.success("Minutes saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the minutes"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Attendance and minutes</DialogTitle>
          <DialogDescription>Saving marks the meeting as held. Log concerns separately so each gets an owner.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label>Residents present <span className="text-muted-foreground font-normal">({picked.size})</span></Label>
              <div className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" className="cursor-pointer" onClick={() => setPicked(new Set((residents ?? []).map((r) => r._id)))}>All</Button>
                <Button type="button" size="sm" variant="ghost" className="cursor-pointer" onClick={() => setPicked(new Set())}>None</Button>
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Find a resident" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border p-2 grid gap-1 sm:grid-cols-2">
              {residents === undefined
                ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8" />)
                : shown.length === 0
                  ? <p className="text-sm text-muted-foreground p-2">No residents match.</p>
                  : shown.map((r) => (
                    <label key={r._id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted cursor-pointer text-sm">
                      <Checkbox checked={picked.has(r._id)} onCheckedChange={() => toggle(r._id)} />
                      <span className="truncate">{r.name}</span>
                      {r.unitNumber && <span className="text-xs text-muted-foreground ml-auto">Apt {r.unitNumber}</span>}
                    </label>
                  ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-others">Staff and guests</Label>
            <Input id="mi-others" maxLength={LIMITS.otherAttendees} placeholder="Activities director, ombudsman" value={otherAttendees} onChange={(e) => setOthers(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mi-text">Minutes</Label>
            <Textarea id="mi-text" rows={8} maxLength={LIMITS.minutes} placeholder="Old business reviewed. Residents asked about the holiday schedule..." value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save minutes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
