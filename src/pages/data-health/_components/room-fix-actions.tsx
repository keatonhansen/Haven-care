import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { BedDouble, Link2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { HealthIssue } from "@/convex/dataHealth.ts";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { errorMessage } from "../_lib/errors.ts";

type Props = { issue: HealthIssue };

/** Fix buttons for apartments marked occupied with nobody linked, and residents with no apartment. */
export default function RoomFixActions({ issue }: Props) {
  const link = useMutation(api.dataCleanup.linkResident);
  const vacate = useMutation(api.dataCleanup.markVacant);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't update the apartment"));
    } finally {
      setBusy(false);
    }
  };

  const s = issue.suggestion;
  const quickLink = () => {
    if (issue.roomId && s?.leadId) return run(() => link({ roomId: issue.roomId!, leadId: s.leadId! }), `Linked ${s.label}`);
    if (issue.leadId && s?.roomId) return run(() => link({ roomId: s.roomId!, leadId: issue.leadId! }), `Linked to ${s.label}`);
  };

  return (
    <>
      {s && (
        <Button size="sm" onClick={quickLink} disabled={busy} className="cursor-pointer h-9">
          {busy ? <Spinner /> : <Link2 className="w-4 h-4 mr-1.5" />}
          Link {s.label}
        </Button>
      )}
      <Button size="sm" variant={s ? "secondary" : "default"} onClick={() => setPicking(true)} disabled={busy} className="cursor-pointer h-9">
        {s ? "Pick another" : "Link…"}
      </Button>
      {issue.kind === "room_no_resident" && (
        <Button size="sm" variant="ghost" onClick={() => run(() => vacate({ roomId: issue.roomId! }), "Marked vacant")} disabled={busy} className="cursor-pointer h-9">
          <BedDouble className="w-4 h-4 mr-1.5" /> Mark vacant
        </Button>
      )}
      {picking && <PickDialog issue={issue} onClose={() => setPicking(false)} onPick={(roomId, leadId) => run(() => link({ roomId, leadId }), "Linked").then(() => setPicking(false))} />}
    </>
  );
}

function PickDialog({ issue, onClose, onPick }: {
  issue: HealthIssue;
  onClose: () => void;
  onPick: (roomId: Id<"rooms">, leadId: Id<"leads">) => Promise<void>;
}) {
  const options = useQuery(api.dataCleanup.cleanupOptions);
  const [value, setValue] = useState<string>("");
  const pickingResident = issue.kind === "room_no_resident";

  // Residents without an apartment are listed first, since they're the likely match
  const choices = options
    ? pickingResident
      ? [...options.residents].sort((a, b) => Number(!!a.roomNumber) - Number(!!b.roomNumber)).map((r) => ({
          id: r._id as string, label: r.roomNumber ? `${r.name} (in Apt ${r.roomNumber})` : r.name, disabled: !!r.roomNumber,
        }))
      : options.vacantRooms.map((r) => ({ id: r._id as string, label: `Apt ${r.roomNumber}`, disabled: false }))
    : [];

  const confirm = () => {
    if (!value) return;
    if (pickingResident) void onPick(issue.roomId!, value as Id<"leads">);
    else void onPick(value as Id<"rooms">, issue.leadId!);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{pickingResident ? "Who lives here?" : "Which apartment?"}</DialogTitle>
          <DialogDescription>{issue.title}</DialogDescription>
        </DialogHeader>
        {options === undefined ? (
          <Spinner />
        ) : choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{pickingResident ? "No current residents to pick from." : "No open apartments. Free one up on the apartment board first."}</p>
        ) : (
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder={pickingResident ? "Pick a resident" : "Pick an apartment"} /></SelectTrigger>
            <SelectContent>
              {choices.map((c) => <SelectItem key={c.id} value={c.id} disabled={c.disabled}>{c.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={confirm} disabled={!value} className="cursor-pointer">Link</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
