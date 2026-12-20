import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { FLAG_LABELS, LAB_PRESETS, LIMITS, RESULT_FLAGS, autoFlag } from "@/convex/labsLogic.ts";
import type { ResultFlag } from "@/convex/labsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { FLAG_TEXT, type Lab } from "./lab-lib.ts";

const MAX_FILE_MB = 15;
type Row = { key: number; name: string; value: string; unit: string; low: string; high: string; flag: ResultFlag | "auto" };

let nextKey = 0;
const blankRow = (name = "", unit = ""): Row => ({ key: nextKey++, name, value: "", unit, low: "", high: "", flag: "auto" });

function rowsFor(testName: string): Row[] {
  const preset = LAB_PRESETS.find((p) => p.name.toLowerCase() === testName.trim().toLowerCase());
  return preset ? preset.components.map((c) => blankRow(c.name, c.unit)) : [blankRow(testName.trim())];
}

const toNumber = (s: string) => (s.trim() === "" ? undefined : Number(s));
const effectiveFlag = (r: Row): ResultFlag => (r.flag === "auto" ? autoFlag(r.value, toNumber(r.low), toNumber(r.high)) : r.flag);

/** Enter a lab's results line by line. Values outside the range are flagged as you type. */
export default function ResultDialog({ lab, onClose }: { lab: Lab; onClose: () => void }) {
  const generateUploadUrl = useMutation(api.labs.generateUploadUrl);
  const recordResult = useMutation(api.labs.recordResult);
  const today = localToday();
  const fileRef = useRef<HTMLInputElement>(null);
  const [resultedOn, setResultedOn] = useState(today);
  const [rows, setRows] = useState<Row[]>(() => rowsFor(lab.testName));
  const [summary, setSummary] = useState("");
  const [critical, setCritical] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // Preset lines left empty are dropped, so a partial panel can still be saved
  const filled = rows.filter((r) => r.value.trim());

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE_MB * 1024 * 1024) return toast.error(`Files must be under ${MAX_FILE_MB} MB`);
    setFile(f);
  };

  const submit = async () => {
    if (filled.length === 0) return toast.error("Enter at least one result value");
    if (filled.some((r) => [r.low, r.high].some((x) => x.trim() !== "" && Number.isNaN(Number(x))))) return toast.error("Ranges must be numbers");
    setSaving(true);
    try {
      let storageId: Id<"_storage"> | undefined;
      if (file) {
        const url = await generateUploadUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
        if (!res.ok) throw new Error("upload failed");
        storageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      const result = await recordResult({
        id: lab._id, resultedOn, today, summary: summary || undefined, critical, storageId, fileName: file?.name,
        components: filled.map((r) => ({
          name: r.name, value: r.value, unit: r.unit || undefined, low: toNumber(r.low), high: toNumber(r.high),
          flag: r.flag === "auto" ? undefined : r.flag,
        })),
      });
      toast.success(result.abnormal ? "Result saved. The nurse has been alerted." : "Result saved");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the result"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enter results: {lab.testName}</DialogTitle>
          <DialogDescription>{lab.residentName ? `${lab.residentName} · ` : ""}Copy each value and the normal range from the lab report.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5 max-w-48">
            <Label>Result date</Label>
            <Input type="date" value={resultedOn} min={lab.orderedOn} max={today} onChange={(e) => setResultedOn(e.target.value)} />
          </div>

          <div className="space-y-2">
            <div className="hidden sm:grid grid-cols-[1.4fr_1fr_0.7fr_0.6fr_0.6fr_1fr_auto] gap-2 text-xs font-medium text-muted-foreground px-0.5">
              <span>Test</span><span>Value</span><span>Unit</span><span>Low</span><span>High</span><span>Flag</span><span className="w-8" />
            </div>
            {rows.map((r) => {
              const flag = effectiveFlag(r);
              return (
                <div key={r.key} className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_0.7fr_0.6fr_0.6fr_1fr_auto] gap-2 rounded-lg border sm:border-0 p-2 sm:p-0">
                  <Input aria-label="Test" value={r.name} maxLength={LIMITS.componentName} onChange={(e) => update(r.key, { name: e.target.value })} placeholder="Potassium" className="col-span-2 sm:col-span-1" />
                  <Input aria-label="Value" value={r.value} maxLength={LIMITS.value} onChange={(e) => update(r.key, { value: e.target.value })} placeholder="4.2"
                    className={cn(FLAG_TEXT[flag])} />
                  <Input aria-label="Unit" value={r.unit} maxLength={LIMITS.unit} onChange={(e) => update(r.key, { unit: e.target.value })} placeholder="mmol/L" />
                  <Input aria-label="Low" inputMode="decimal" value={r.low} onChange={(e) => update(r.key, { low: e.target.value })} placeholder="3.5" />
                  <Input aria-label="High" inputMode="decimal" value={r.high} onChange={(e) => update(r.key, { high: e.target.value })} placeholder="5.1" />
                  <Select value={r.flag} onValueChange={(v) => update(r.key, { flag: v as Row["flag"] })}>
                    <SelectTrigger aria-label="Flag" className={cn("cursor-pointer", FLAG_TEXT[flag])}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Auto ({FLAG_LABELS[effectiveFlag({ ...r, flag: "auto" })]})</SelectItem>
                      {RESULT_FLAGS.map((f) => <SelectItem key={f} value={f}>{FLAG_LABELS[f]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button size="icon" variant="ghost" aria-label="Remove line" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    disabled={rows.length === 1} className="cursor-pointer justify-self-end"><Trash2 className="w-4 h-4" /></Button>
                </div>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => setRows((rs) => [...rs, blankRow()])} disabled={rows.length >= LIMITS.components} className="cursor-pointer -ml-2">
              <Plus className="w-4 h-4" />Add line
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label>Comments from the lab</Label>
            <Textarea value={summary} maxLength={LIMITS.summary} rows={2} onChange={(e) => setSummary(e.target.value)} placeholder="Hemolyzed sample, recollect advised" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="secondary" className="cursor-pointer" onClick={() => fileRef.current?.click()}>
              <Paperclip className="w-4 h-4" />{file ? file.name : "Attach lab report"}
            </Button>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={critical} onCheckedChange={(c) => setCritical(c === true)} />
              The lab called this in as a critical value
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Save result"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
