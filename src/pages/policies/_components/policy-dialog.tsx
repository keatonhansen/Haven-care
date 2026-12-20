import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Paperclip, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { POLICY_CATEGORIES, POLICY_KINDS, type PolicyKind } from "@/convex/policyLogic.ts";
import { ROLE_KEYS, ROLE_LABELS, type RoleKey } from "@/convex/permissionsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { uploadFile } from "@/lib/upload-file.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

export type PolicyDraft = {
  _id: Id<"policies">; kind: PolicyKind; category: string; number: string | null; title: string; body: string;
  fileName: string | null; effectiveDate: string; requiresAck: boolean; audience: RoleKey[]; companyWide: boolean;
};

/** Publish a new policy, or edit one (optionally as a new version that needs re-acknowledgment). */
export default function PolicyDialog({ locationId, isCorporate, existing, onClose }: {
  locationId: Id<"locations"> | undefined; isCorporate: boolean; existing: PolicyDraft | null; onClose: () => void;
}) {
  const create = useMutation(api.policies.create);
  const update = useMutation(api.policies.update);
  const getUploadUrl = useMutation(api.policies.generateUploadUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({
    kind: existing?.kind ?? ("policy" as PolicyKind), category: existing?.category ?? "Administration", number: existing?.number ?? "",
    title: existing?.title ?? "", body: existing?.body ?? "", effectiveDate: existing?.effectiveDate ?? todayLocal(),
    requiresAck: existing?.requiresAck ?? true, audience: existing?.audience ?? ([] as RoleKey[]), companyWide: existing?.companyWide ?? false,
    newVersion: false, changeNote: "",
  });
  // Undefined keeps the existing file; null removes it
  const [file, setFile] = useState<{ id: Id<"_storage">; name: string } | null | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const toggleRole = (r: RoleKey) => set({ audience: f.audience.includes(r) ? f.audience.filter((x) => x !== r) : [...f.audience, r] });
  const fileName = file === undefined ? existing?.fileName ?? null : file?.name ?? null;

  const attach = async (picked: File) => {
    setUploading(true);
    try { setFile({ id: await uploadFile(getUploadUrl, picked), name: picked.name }); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); }
    finally { setUploading(false); }
  };

  const save = async () => {
    const common = {
      kind: f.kind, category: f.category, number: f.number || undefined, title: f.title, body: f.body, effectiveDate: f.effectiveDate,
      requiresAck: f.requiresAck, audience: f.audience,
    };
    setBusy(true);
    try {
      if (existing) {
        // Keeping the file needs its storage id, which the server still has. Only send what changed.
        await update({
          id: existing._id, ...common, newVersion: f.newVersion, changeNote: f.changeNote || undefined,
          ...(file === undefined ? { keepFile: true } : { storageId: file?.id, fileName: file?.name }),
        });
      } else {
        await create({ ...common, storageId: file?.id, fileName: file?.name, locationId, companyWide: f.companyWide });
      }
      toast.success(existing ? (f.newVersion ? "New version published" : "Saved") : "Policy published");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit policy" : "New policy"}</DialogTitle>
          <DialogDescription>Write it here or attach your existing document. Markdown headings and lists are supported.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select value={f.kind} onValueChange={(v) => set({ kind: v as PolicyKind })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{POLICY_KINDS.map((k) => <SelectItem key={k.key} value={k.key}>{k.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={f.category} onValueChange={(v) => set({ category: v })}>
              <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{POLICY_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pol-num">Number</Label>
            <Input id="pol-num" value={f.number} onChange={(e) => set({ number: e.target.value })} placeholder="MED-04" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pol-title">Title</Label>
            <Input id="pol-title" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Medication Administration" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pol-eff">Effective</Label>
            <Input id="pol-eff" type="date" value={f.effectiveDate} onChange={(e) => set({ effectiveDate: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="pol-body">Policy text</Label>
            <Textarea id="pol-body" rows={10} value={f.body} onChange={(e) => set({ body: e.target.value })} className="font-mono text-sm"
              placeholder={"## Purpose\nResidents receive medications as ordered.\n\n## Procedure\n1. Verify the right resident..."} />
          </div>
          <div className="sm:col-span-3 flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,image/*" className="hidden"
              onChange={(e) => { const p = e.target.files?.[0]; if (p) attach(p); e.target.value = ""; }} />
            <Button variant="secondary" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()} className="cursor-pointer">
              {uploading ? <Spinner /> : <Paperclip className="w-4 h-4" />}{fileName ?? "Attach document"}
            </Button>
            {fileName && <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => setFile(null)}><X className="w-4 h-4" />Remove file</Button>}
          </div>
          <label className="sm:col-span-3 flex items-center gap-2 text-sm cursor-pointer">
            <Switch checked={f.requiresAck} onCheckedChange={(c) => set({ requiresAck: c })} />Staff must read and acknowledge
          </label>
          <div className="sm:col-span-3 space-y-1.5">
            <Label>Who it's for <span className="font-normal text-muted-foreground">(none picked = all staff)</span></Label>
            <div className="flex flex-wrap gap-1.5">
              {ROLE_KEYS.map((r) => (
                <button key={r} type="button" onClick={() => toggleRole(r)}
                  className={cn("rounded-full border px-2.5 py-1 text-xs cursor-pointer", f.audience.includes(r) ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}>
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>
          {!existing && isCorporate && (
            <label className="sm:col-span-3 flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={f.companyWide} onCheckedChange={(c) => set({ companyWide: c === true })} />Every community (company-wide)
            </label>
          )}
          {existing && (
            <div className="sm:col-span-3 rounded-xl border p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={f.newVersion} onCheckedChange={(c) => set({ newVersion: c === true })} />
                Publish as a new version (staff acknowledge again)
              </label>
              {f.newVersion && <Input value={f.changeNote} onChange={(e) => set({ changeNote: e.target.value })} placeholder="What changed, e.g. Updated PRN documentation steps" />}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || uploading || !f.title.trim() || (f.newVersion && !f.changeNote.trim())} className="cursor-pointer">
            {busy && <Spinner />}{existing ? "Save" : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
