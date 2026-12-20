import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { FORM_KINDS, FORM_KIND_LABELS, LIMITS } from "@/convex/codeStatusLogic.ts";
import type { FormKind } from "@/convex/codeStatusLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const MAX_FILE_MB = 15;

/** Record a signed POLST, DNR order, living will or healthcare POA, with an optional scan. */
export default function FormDialog({ leadId, hasActive, onClose }: { leadId: Id<"leads">; hasActive: (k: FormKind) => boolean; onClose: () => void }) {
  const generateUploadUrl = useMutation(api.codeStatus.generateUploadUrl);
  const addForm = useMutation(api.codeStatus.addForm);
  const today = localToday();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<FormKind>("polst");
  const [signedOn, setSignedOn] = useState(today);
  const [expiresOn, setExpiresOn] = useState("");
  const [physicianName, setPhysicianName] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [replacePrevious, setReplacePrevious] = useState(true);
  const [saving, setSaving] = useState(false);

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE_MB * 1024 * 1024) return toast.error(`Files must be under ${MAX_FILE_MB} MB`);
    setFile(f);
  };

  const submit = async () => {
    setSaving(true);
    try {
      let storageId: Id<"_storage"> | undefined;
      if (file) {
        const url = await generateUploadUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
        if (!res.ok) throw new Error("upload failed");
        storageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      await addForm({
        leadId, kind, signedOn, expiresOn: expiresOn || undefined, physicianName: physicianName || undefined,
        notes: notes || undefined, storageId, fileName: file?.name, replacePrevious: hasActive(kind) && replacePrevious, today,
      });
      toast.success("Form added");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't add the form"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Add a signed form</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Form</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as FormKind)}>
              <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{FORM_KINDS.map((k) => <SelectItem key={k} value={k}>{FORM_KIND_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Signed on</Label>
              <Input type="date" value={signedOn} max={today} onChange={(e) => setSignedOn(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Expires (if any)</Label>
              <Input type="date" value={expiresOn} min={signedOn} onChange={(e) => setExpiresOn(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Signing provider</Label>
            <Input value={physicianName} maxLength={LIMITS.physician} onChange={(e) => setPhysicianName(e.target.value)} placeholder="Dr. Jane Smith" />
          </div>
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} maxLength={LIMITS.formNotes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="Original in the red folder at the nurses' station" />
          </div>
          <div className="space-y-1.5">
            <Label>Scanned copy</Label>
            <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
            <Button type="button" size="sm" variant="secondary" className="cursor-pointer" onClick={() => fileRef.current?.click()}>
              <Paperclip className="w-4 h-4" />{file ? file.name : "Attach PDF or photo"}
            </Button>
          </div>
          {hasActive(kind) && (
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <Checkbox checked={replacePrevious} onCheckedChange={(c) => setReplacePrevious(c === true)} className="mt-0.5" />
              <span>This replaces the current {FORM_KIND_LABELS[kind]} on file</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={submit} disabled={saving} className="cursor-pointer">{saving ? "Saving..." : "Add form"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
