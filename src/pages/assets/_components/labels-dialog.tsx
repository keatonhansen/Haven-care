import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import QrImage from "./qr-image.tsx";
import { assetUrl } from "../_lib/status.ts";

export type LabelAsset = { _id: string; tag: string; name: string };

/**
 * Printable QR labels. The print view hides the rest of the app so only the sheet prints
 * (2 inch labels, three across, which fits standard label sheets).
 */
export default function LabelsDialog({ assets, community, onClose }: { assets: LabelAsset[]; community: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="no-print">
          <DialogTitle>Print asset tags</DialogTitle>
          <DialogDescription>Stick each tag on its equipment. Scanning it with a phone camera opens the asset's history.</DialogDescription>
        </DialogHeader>
        <div className="print-area grid grid-cols-2 sm:grid-cols-3 gap-3 print:grid-cols-3 print:gap-2 print:content-start print:p-4 print:bg-white">
          {assets.map((a) => (
            <div key={a._id} className="rounded-lg border-2 border-dashed border-neutral-300 bg-white p-2 text-black flex items-center gap-2 break-inside-avoid">
              <QrImage value={assetUrl(a._id)} size={72} />
              <div className="min-w-0">
                <p className="font-mono text-sm font-bold">{a.tag}</p>
                <p className="text-xs leading-tight line-clamp-2">{a.name}</p>
                <p className="text-[10px] text-neutral-600 truncate">{community} · scan for history</p>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter className="no-print">
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Close</Button>
          <Button onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print {assets.length} tag{assets.length === 1 ? "" : "s"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
