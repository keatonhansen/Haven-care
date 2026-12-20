import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { CheckCircle2, FileScan, RotateCcw, Upload, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { IMPORT_MIME_TYPES, MAX_IMPORT_BYTES } from "@/convex/chartImportLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ReviewDialog, { type ImportRow } from "./review-dialog.tsx";

function StatusLine({ row, onReview, onRetry }: { row: ImportRow; onReview: () => void; onRetry: () => void }) {
  if (row.status === "reading") return <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" />Reading…</span>;
  if (row.status === "failed") {
    return (
      <span className="flex items-center gap-2">
        <span className="flex items-center gap-1 text-xs text-destructive"><XCircle className="w-3.5 h-3.5" />{row.error ?? "Couldn't read"}</span>
        <Button size="sm" variant="ghost" onClick={onRetry} className="h-7 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" />Retry</Button>
      </span>
    );
  }
  if (row.status === "ready") {
    const n = row.diff.filter((d) => d.status !== "same").length
      + (row.canChartClinical ? (row.extracted?.medications.length ?? 0) + (row.extracted?.vitals.length ?? 0) + (row.extracted?.clinicalSummary ? 1 : 0) : 0);
    return <Button size="sm" onClick={onReview} className="h-7 cursor-pointer">Review{n > 0 ? ` ${n}` : ""}</Button>;
  }
  if (row.status === "applied") {
    const parts = [
      row.appliedFields.length && `${row.appliedFields.length} field${row.appliedFields.length === 1 ? "" : "s"}`,
      row.chartedMeds && `${row.chartedMeds} med${row.chartedMeds === 1 ? "" : "s"}`,
      row.chartedVitals && `${row.chartedVitals} vitals`,
      row.chartedNote && "a note",
    ].filter(Boolean);
    return <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />{parts.join(", ")} charted by {row.appliedByName}</span>;
  }
  return <Badge variant="secondary">Dismissed</Badge>;
}

/** Upload a received document; it is read automatically and waits for staff review. */
export default function ChartImportCard({ leadId, residentName }: { leadId: Id<"leads">; residentName: string }) {
  const rows = useQuery(api.chartImports.listForResident, { leadId });
  const getUrl = useMutation(api.chartImports.generateUploadUrl);
  const start = useMutation(api.chartImports.start);
  const retry = useMutation(api.chartImports.retry);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [reviewId, setReviewId] = useState<Id<"chart_imports"> | null>(null);

  if (rows === undefined) return <Skeleton className="h-28 w-full rounded-xl" />;
  if (rows === null) return null;
  const reviewing = rows.find((r) => r._id === reviewId && r.status === "ready");

  const upload = async (file: File) => {
    if (!(IMPORT_MIME_TYPES as readonly string[]).includes(file.type)) return toast.error("Upload a PDF or a photo (JPG, PNG or WEBP)");
    if (file.size > MAX_IMPORT_BYTES) return toast.error("File is larger than 5 MB. Split it or scan at a lower resolution.");
    setUploading(true);
    try {
      const url = await getUrl({ leadId });
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error("Upload failed");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await start({ leadId, storageId, fileName: file.name });
      toast.success("Reading the document. It'll be ready to review in a moment.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't upload"));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };
  const onRetry = async (id: Id<"chart_imports">) => {
    try { await retry({ id }); } catch (err) { toast.error(errorText(err, "Couldn't retry")); }
  };

  return (
    <Card className="py-4">
      <CardContent className="px-4 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="basis-full sm:basis-0 sm:flex-1 min-w-0 space-y-1">
            <h3 className="flex items-center gap-1.5 font-semibold"><FileScan className="w-4 h-4 text-primary" />Read a received document</h3>
            <p className="text-xs text-muted-foreground">
              Upload a discharge summary, H&amp;P, physician orders, face sheet, insurance card or POA paperwork. The app pulls out diagnoses, code status, contacts, insurance, medications, vitals and clinical notes for you to review. Nothing is charted until you approve it, and medications need a signed order.
            </p>
          </div>
          <input ref={input} type="file" accept={IMPORT_MIME_TYPES.join(",")} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <Button size="sm" onClick={() => input.current?.click()} disabled={uploading} className="cursor-pointer">
            {uploading ? <Spinner /> : <Upload className="w-4 h-4" />}Upload document
          </Button>
        </div>

        {rows.length > 0 && (
          <div className="rounded-lg border divide-y">
            {rows.map((r) => (
              <div key={r._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="flex-1 min-w-0 basis-48">
                  <p className="text-sm truncate">
                    {r.fileUrl ? <a href={r.fileUrl} target="_blank" rel="noreferrer" className="hover:underline">{r.fileName}</a> : r.fileName}
                    {r.extracted?.documentKind && <span className="text-muted-foreground"> · {r.extracted.documentKind}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{r.uploadedByName} · {formatDistanceToNow(new Date(r.uploadedAt), { addSuffix: true })}</p>
                </div>
                <StatusLine row={r} onReview={() => setReviewId(r._id)} onRetry={() => void onRetry(r._id)} />
              </div>
            ))}
          </div>
        )}
      </CardContent>
      {reviewing && <ReviewDialog key={reviewing._id} row={reviewing} residentName={residentName} onClose={() => setReviewId(null)} />}
    </Card>
  );
}
