import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { WASTE_KINDS, type WasteKind } from "@/convex/medWasteLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

/** A sharps or regulated medical waste pickup, with the hauler's manifest attached. */
export default function PickupDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const record = useMutation(api.medWaste.recordPickup);
  const getUploadUrl = useMutation(api.medWaste.generateUploadUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ kind: "sharps" as WasteKind, pickupDate: todayLocal(), hauler: "", manifestNumber: "", containers: "1", weight: "" });
  const [manifest, setManifest] = useState<{ id: Id<"_storage">; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const attach = async (file: File) => {
    setUploading(true);
    try { setManifest({ id: await uploadFile(getUploadUrl, file), name: file.name }); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); }
    finally { setUploading(false); }
  };

  const save = async () => {
    const containers = Number(f.containers);
    const weightLbs = f.weight.trim() ? Number(f.weight) : undefined;
    setBusy(true);
    try {
      await record({
        locationId, kind: f.kind, pickupDate: f.pickupDate, hauler: f.hauler, manifestNumber: f.manifestNumber || undefined,
        containers, weightLbs, manifestStorageId: manifest?.id,
      });
      toast.success("Pickup recorded");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Record waste pickup</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5 col-span-2">
            <Label>What went out</Label>
            <Select value={f.kind} onValueChange={(v) => set({ kind: v as WasteKind })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{WASTE_KINDS.map((k) => <SelectItem key={k.key} value={k.key}>{k.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wp-date">Pickup date</Label>
            <Input id="wp-date" type="date" value={f.pickupDate} max={todayLocal()} onChange={(e) => set({ pickupDate: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wp-hauler">Hauler</Label>
            <Input id="wp-hauler" value={f.hauler} onChange={(e) => set({ hauler: e.target.value })} placeholder="Stericycle" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wp-man">Manifest #</Label>
            <Input id="wp-man" value={f.manifestNumber} onChange={(e) => set({ manifestNumber: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wp-cont">Containers</Label>
            <Input id="wp-cont" inputMode="numeric" value={f.containers} onChange={(e) => set({ containers: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wp-wt">Weight (lbs)</Label>
            <Input id="wp-wt" inputMode="decimal" value={f.weight} onChange={(e) => set({ weight: e.target.value })} />
          </div>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) attach(file); e.target.value = ""; }} />
          <Button variant="secondary" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()} className="col-span-2 cursor-pointer">
            {uploading ? <Spinner /> : <Paperclip className="w-4 h-4" />}{manifest ? manifest.name : "Attach manifest"}
          </Button>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || uploading || !f.hauler.trim()} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
