import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { FlaskConical, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { errorMessage } from "../_lib/errors.ts";

const STAGE_LABEL: Record<string, string> = {
  inquiry: "Inquiry", tour: "Tour", application: "Application", approved: "Approved", moved_in: "Resident", moved_out: "Moved out",
};

/** Lists practice and imported test residents and removes the ones an administrator picks. */
export default function TestResidentsCard() {
  const options = useQuery(api.dataCleanup.cleanupOptions);
  const remove = useMutation(api.dataCleanup.removeResidents);
  const candidates = useMemo(() => options?.testCandidates ?? [], [options]);
  // Records the import marked as test data start out selected; look-alike names never do
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(candidates.filter((c) => c.flagged).map((c) => c._id as string));
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  if (!options || !options.canRemove) return null;
  if (candidates.length === 0 && options.removing === 0) return null;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const allOn = candidates.length > 0 && candidates.every((c) => selected.has(c._id));

  const submit = async () => {
    setBusy(true);
    try {
      const n = await remove({ leadIds: [...selected] as Id<"leads">[], confirmText: typed });
      toast.success(`Removing ${n} resident${n === 1 ? "" : "s"}. This finishes in the background.`);
      setConfirming(false);
      setTyped("");
      setPicked(new Set());
    } catch (err) {
      toast.error(errorMessage(err, "Couldn't remove those residents"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <CardTitle className="text-base flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-muted-foreground" />
            Test residents
            <Badge variant="secondary">{candidates.length}</Badge>
          </CardTitle>
          <CardDescription className="mt-1">
            Practice or imported sample records. Removing deletes the resident and everything on their chart. This can't be undone.
          </CardDescription>
        </div>
        <Button size="sm" variant="destructive" disabled={selected.size === 0} onClick={() => setConfirming(true)} className="cursor-pointer">
          <Trash2 className="w-4 h-4 mr-1.5" /> Remove {selected.size}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {options.removing > 0 && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Removing {options.removing} resident{options.removing === 1 ? "" : "s"}…</p>
        )}
        {candidates.length > 0 && (
          <>
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer w-fit">
              <Checkbox checked={allOn} onCheckedChange={(on) => setPicked(new Set(on ? candidates.map((c) => c._id as string) : []))} />
              Select all
            </label>
            <div className="max-h-72 overflow-auto rounded-lg border divide-y">
              {candidates.map((c) => (
                <label key={c._id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                  <Checkbox checked={selected.has(c._id)} onCheckedChange={() => toggle(c._id)} />
                  <span className="flex-1 min-w-0 truncate">{c.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">{STAGE_LABEL[c.stage] ?? c.stage}</span>
                  {c.flagged ? <Badge variant="secondary" className="shrink-0">Test</Badge> : <Badge variant="outline" className="shrink-0">Check name</Badge>}
                </label>
              ))}
            </div>
          </>
        )}
      </CardContent>

      <Dialog open={confirming} onOpenChange={(o) => { if (!o) { setConfirming(false); setTyped(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {selected.size} resident{selected.size === 1 ? "" : "s"}?</DialogTitle>
            <DialogDescription>
              Their medications, charting, documents, billing, family messages and every other record will be permanently deleted.
              The audit log keeps a note that they were removed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="confirm-delete">Type DELETE to confirm</Label>
            <Input id="confirm-delete" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" autoComplete="off" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)} className="cursor-pointer">Cancel</Button>
            <Button variant="destructive" onClick={submit} disabled={busy || typed.trim().toUpperCase() !== "DELETE"} className="cursor-pointer">
              {busy && <Spinner />} Remove permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
