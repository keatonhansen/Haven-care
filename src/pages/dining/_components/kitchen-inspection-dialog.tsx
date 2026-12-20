import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip, Plus, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KITCHEN_TYPES, RESULT_LABELS, typeDef, type KitchenResult, type KitchenType } from "@/convex/kitchenInspectionLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Finding = { text: string; critical: boolean };
const RESULTS: KitchenResult[] = ["pass", "pass_with_findings", "fail"];

export default function KitchenInspectionDialog({ locationId, initialType, onClose }: {
  locationId: Id<"locations">; initialType: KitchenType; onClose: () => void;
}) {
  const record = useMutation(api.kitchenInspections.record);
  const getUploadUrl = useMutation(api.kitchenInspections.generateUploadUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<KitchenType>(initialType);
  const [date, setDate] = useState(todayLocal());
  const [result, setResult] = useState<KitchenResult>("pass");
  const [inspector, setInspector] = useState("");
  const [score, setScore] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [notes, setNotes] = useState("");
  const [findings, setFindings] = useState<Finding[]>([]);
  const [cert, setCert] = useState<{ id: Id<"_storage">; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const setFinding = (i: number, patch: Partial<Finding>) => setFindings((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  const attach = async (file: File) => {
    setUploading(true);
    try {
      setCert({ id: await uploadFile(getUploadUrl, file), name: file.name });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    const scoreNum = score.trim() ? Number(score) : undefined;
    if (scoreNum !== undefined && !Number.isFinite(scoreNum)) return toast.error("Enter the score as a number");
    setBusy(true);
    try {
      await record({
        locationId, type, date, result, inspector: inspector || undefined, score: scoreNum, notes: notes || undefined,
        nextDue: nextDue || undefined, findings: findings.filter((f) => f.text.trim()),
        certificateStorageId: cert?.id, certificateName: cert?.name,
      });
      toast.success("Inspection saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the inspection"));
    } finally {
      setBusy(false);
    }
  };

  const needsFindings = result !== "pass" && !findings.some((f) => f.text.trim());

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record kitchen inspection</DialogTitle>
          <DialogDescription>{typeDef(type).hint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as KitchenType)}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{KITCHEN_TYPES.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ki-date">Date</Label>
              <Input id="ki-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ki-next">Next due <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <Input id="ki-next" type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ki-insp">Inspector / vendor</Label>
              <Input id="ki-insp" value={inspector} onChange={(e) => setInspector(e.target.value)} placeholder={type === "dietitian" ? "Jane Smith, RD" : "SW Utah Health Dept."} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ki-score">Score</Label>
              <Input id="ki-score" inputMode="numeric" value={score} onChange={(e) => setScore(e.target.value)} placeholder="96" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Result</Label>
            <ToggleGroup type="single" variant="outline" value={result} onValueChange={(v) => RESULTS.includes(v as KitchenResult) && setResult(v as KitchenResult)} className="w-full">
              {RESULTS.map((r) => <ToggleGroupItem key={r} value={r} className="flex-1 cursor-pointer text-xs sm:text-sm">{RESULT_LABELS[r]}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Findings</Label>
              <Button size="sm" variant="ghost" className="h-7 cursor-pointer" onClick={() => setFindings((fs) => [...fs, { text: "", critical: false }])}>
                <Plus className="w-3.5 h-3.5" />Add finding
              </Button>
            </div>
            {findings.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input value={f.text} onChange={(e) => setFinding(i, { text: e.target.value })} placeholder="Cold-holding at 44°F in reach-in" className="flex-1" />
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <Checkbox checked={f.critical} onCheckedChange={(c) => setFinding(i, { critical: c === true })} />Critical
                </label>
                <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Remove" onClick={() => setFindings((fs) => fs.filter((_, j) => j !== i))}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ))}
            {needsFindings && <p className="text-xs text-destructive">List what the inspector found.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ki-notes">Notes</Label>
            <Textarea id="ki-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) attach(f); e.target.value = ""; }} />
          <Button variant="secondary" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()} className="cursor-pointer">
            {uploading ? <Spinner /> : <Paperclip className="w-4 h-4" />}{cert ? cert.name : "Attach report or certificate"}
          </Button>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || uploading || needsFindings} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
