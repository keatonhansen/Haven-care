import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Camera, ImagePlus, Loader2, ScanLine, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { CAMERA_ERROR_TEXT, useCamera } from "@/hooks/use-camera.ts";
import { pagesToPdf, scanFileName } from "@/lib/scan.ts";

type Page = { id: number; blob: Blob; url: string };

type Props = {
  open: boolean;
  title?: string;
  /** Used to name the PDF, e.g. "Jane Doe CPR card" */
  label?: string;
  onClose: () => void;
  onDone: (file: File) => void;
  /** Keep the camera running after each document so staff can scan a stack, one document at a time */
  continuous?: boolean;
  doneLabel?: string;
};

/** Photograph one or more pages of a paper document and combine them into a single PDF. */
export default function ScanDialog({ open, title = "Scan document", label, onClose, onDone, continuous, doneLabel }: Props) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl gap-4 p-4 sm:p-6">
        {/* Mounting only while open turns the camera off when the dialog closes */}
        {open && <ScanBody title={title} label={label} onClose={onClose} onDone={onDone} continuous={continuous} doneLabel={doneLabel} />}
      </DialogContent>
    </Dialog>
  );
}

function ScanBody({ title, label, onClose, onDone, continuous, doneLabel = "Use scan" }: Omit<Props, "open"> & { title: string }) {
  const cam = useCamera();
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(0);
  const nextId = useRef(1);
  const phoneInput = useRef<HTMLInputElement>(null);

  const addBlobs = (blobs: Blob[]) => {
    setPages((p) => [...p, ...blobs.map((blob) => ({ id: nextId.current++, blob, url: URL.createObjectURL(blob) }))]);
  };

  const removePage = (id: number) => {
    setPages((p) => {
      const gone = p.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return p.filter((x) => x.id !== id);
    });
  };

  const snap = async () => {
    const blob = await cam.capture();
    if (!blob) {
      toast.error("Couldn't take the photo. Try again.");
      return;
    }
    setFlash((f) => f + 1);
    addBlobs([blob]);
  };

  const finish = async () => {
    setBusy(true);
    try {
      const file = await pagesToPdf(pages.map((p) => p.blob), scanFileName(label));
      pages.forEach((p) => URL.revokeObjectURL(p.url));
      if (continuous) setPages([]);
      else cam.stop();
      onDone(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't build the scan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><ScanLine className="size-5 text-primary" />{title}</DialogTitle>
        <DialogDescription>{continuous
          ? `Photograph every page of one document, then tap "${doneLabel}". Repeat for the next document.`
          : "Lay the page flat in good light and fill the frame. Add a photo for each page."}</DialogDescription>
      </DialogHeader>

      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-neutral-900">
        <video ref={cam.videoRef} autoPlay playsInline muted className="h-full w-full object-contain" />
        {cam.active && (
          // Page guide so staff line the document up
          <div className="pointer-events-none absolute inset-[8%] rounded-md border-2 border-dashed border-white/60" />
        )}
        <AnimatePresence>
          {flash > 0 && (
            <motion.div
              key={flash}
              className="pointer-events-none absolute inset-0 bg-white"
              initial={{ opacity: 0.8 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
            />
          )}
        </AnimatePresence>
        {!cam.active && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
            {cam.error ? (
              <p className="max-w-sm text-sm text-white/90">{CAMERA_ERROR_TEXT[cam.error]}</p>
            ) : (
              <p className="max-w-sm text-sm text-white/80">Your browser will ask to use the camera. Photos stay private to your community.</p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {cam.isSupported && cam.error !== "not_found" && (
                <Button onClick={cam.start} disabled={cam.starting} className="cursor-pointer">
                  {cam.starting ? <Loader2 className="animate-spin" /> : <Camera />}
                  {cam.error ? "Try again" : "Start camera"}
                </Button>
              )}
              <Button variant="secondary" onClick={() => phoneInput.current?.click()} className="cursor-pointer">
                <ImagePlus /> Phone camera or photos
              </Button>
            </div>
          </div>
        )}
        {cam.active && (
          <div className="absolute inset-x-0 bottom-3 flex justify-center">
            <button
              type="button"
              aria-label="Take photo"
              onClick={snap}
              className="flex size-16 cursor-pointer items-center justify-center rounded-full border-4 border-white bg-white/25 transition active:scale-95"
            >
              <span className="size-11 rounded-full bg-white" />
            </button>
          </div>
        )}
      </div>

      <input
        ref={phoneInput}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={(e) => {
          addBlobs(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">{pages.length === 0 ? "No pages yet" : `${pages.length} page${pages.length === 1 ? "" : "s"}`}</p>
          {cam.active && (
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => phoneInput.current?.click()}>
              <ImagePlus /> Add from photos
            </Button>
          )}
        </div>
        {pages.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {pages.map((p, i) => (
              <div key={p.id} className="relative shrink-0">
                <img src={p.url} alt={`Page ${i + 1}`} className="h-24 w-20 rounded-md border object-cover" />
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium text-white">{i + 1}</span>
                <button
                  type="button"
                  aria-label={`Remove page ${i + 1}`}
                  onClick={() => removePage(p.id)}
                  className="absolute -right-1.5 -top-1.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-destructive text-white shadow"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <DialogFooter className="gap-2">
        <Button variant="ghost" onClick={onClose} className="cursor-pointer">{continuous ? "Done" : "Cancel"}</Button>
        <Button onClick={finish} disabled={pages.length === 0 || busy} className="cursor-pointer">
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Preparing..." : doneLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
