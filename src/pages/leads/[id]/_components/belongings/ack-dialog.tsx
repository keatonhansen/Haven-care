import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ACK_KINDS, ACK_LABELS, LIMITS, type AckKind } from "@/convex/belongingsLogic.ts";
import { money } from "@/convex/trustLogic.ts";
import SignaturePad from "@/components/signature-pad.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { uploadFile, type BelongingsView } from "./belongings-lib.ts";

type Props = { leadId: Id<"leads">; view: BelongingsView; onClose: () => void };

/** The resident or a family member confirms the list, signing on screen. */
export default function AckDialog({ leadId, view, onClose }: Props) {
  const acknowledge = useMutation(api.belongings.acknowledge);
  const uploadUrl = useMutation(api.belongings.generateUploadUrl);
  const { resident, summary } = view;
  const [kind, setKind] = useState<AckKind>(view.suggestedKind);
  const [signerName, setSignerName] = useState(resident.poaName ?? resident.name);
  const [relationship, setRelationship] = useState(resident.poaName ? resident.poaRelationship ?? "" : "Self");
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blocked = kind === "move_out" && summary.inRoom > 0;

  const save = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusy(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Couldn't read the signature");
      const signatureStorageId = await uploadFile(uploadUrl, blob);
      await acknowledge({ leadId, kind, signerName, relationship, signatureStorageId });
      toast.success("Sign-off saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the sign-off"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sign off on belongings</DialogTitle>
          <DialogDescription>
            Hand the screen to the resident or family member after you've walked through the list together.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>What is being signed</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as AckKind)}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{ACK_KINDS.map((k) => <SelectItem key={k} value={k}>{ACK_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p className="rounded-lg bg-muted p-3 text-sm text-pretty">
            {kind === "move_out"
              ? `I confirm that the ${plural(summary.entries, "entry", "entries")} on ${resident.name}'s belongings list were returned, donated, discarded or noted as missing as shown.`
              : `I confirm that ${resident.name}'s belongings list (${plural(summary.entries, "entry", "entries")}, ${plural(summary.pieces, "piece")}${summary.valueCents ? `, valued at ${money(summary.valueCents)}` : ""}) is accurate and complete.`}
          </p>
          {blocked && (
            <p className="text-sm text-destructive">
              {summary.inRoom} item{summary.inRoom === 1 ? " is" : "s are"} still marked "In room". Record what happened to each item first.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ack-name">Signed by</Label>
              <Input id="ack-name" value={signerName} maxLength={LIMITS.signer} onChange={(e) => setSignerName(e.target.value)} placeholder="Mary Doe" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ack-rel">Relationship</Label>
              <Input id="ack-rel" value={relationship} maxLength={LIMITS.relationship} onChange={(e) => setRelationship(e.target.value)} placeholder="Self, Daughter, POA" />
            </div>
          </div>
          <SignaturePad canvasRef={canvasRef} onDrawnChange={setDrawn} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button
            onClick={save}
            disabled={busy || blocked || !drawn || !signerName.trim() || !relationship.trim()}
            className="cursor-pointer"
          >
            {busy && <Spinner />}Save sign-off
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
