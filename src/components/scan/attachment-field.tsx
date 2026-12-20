import { useRef, useState } from "react";
import { FileText, Paperclip, ScanLine, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import ScanDialog from "./scan-dialog.tsx";
import { ACCEPTED_FILES, MAX_FILE_BYTES } from "@/lib/scan.ts";

type Props = {
  file: File | null;
  onChange: (file: File | null) => void;
  /** Name of the file already saved on the record */
  existingName?: string;
  existingUrl?: string | null;
  /** Used to name scans, e.g. "Jane Doe CPR card" */
  scanLabel?: string;
};

/** Pick a document for a record: scan it with the camera or upload a file. */
export default function AttachmentField({ file, onChange, existingName, existingUrl, scanLabel }: Props) {
  const [scanning, setScanning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const accept = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      toast.error("That file is over 20 MB. Try a smaller file or scan it instead.");
      return;
    }
    onChange(f);
  };

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      {file ? (
        <div className="flex items-center gap-2 text-sm">
          <FileText className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</span>
          <button type="button" aria-label="Remove file" onClick={() => onChange(null)} className="cursor-pointer text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
      ) : existingName ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Paperclip className="size-4 shrink-0" />
          {existingUrl ? (
            <a href={existingUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate underline-offset-2 hover:underline">{existingName}</a>
          ) : (
            <span className="min-w-0 flex-1 truncate">{existingName}</span>
          )}
          <span className="shrink-0 text-xs">On file</span>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No document attached</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" className="cursor-pointer" onClick={() => setScanning(true)}>
          <ScanLine /> {file || existingName ? "Rescan" : "Scan with camera"}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="cursor-pointer" onClick={() => fileRef.current?.click()}>
          <Upload /> Upload file
        </Button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED_FILES}
        className="hidden"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <ScanDialog
        open={scanning}
        label={scanLabel}
        onClose={() => setScanning(false)}
        onDone={(f) => {
          setScanning(false);
          onChange(f);
        }}
      />
    </div>
  );
}
