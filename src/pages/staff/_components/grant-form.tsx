import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { X } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LEVEL_LABELS, REASON_MAX, type AreaKey, type Level } from "@/convex/permissionsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Access = NonNullable<FunctionReturnType<typeof api.staffPermissions.forUser>>;
type Area = Access["areas"][number];

/** End of the picked local day, so "until May 3" includes all of May 3. */
const endOfLocalDay = (ymd: string) => new Date(`${ymd}T23:59:59`).toISOString();
const tomorrowLocal = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Form for adding a personal change: area, level, optional end date and reason. */
export default function GrantForm({ userId, areas, onDone }: { userId: Id<"users">; areas: Area[]; onDone: () => void }) {
  const grant = useMutation(api.staffPermissions.grant);
  const choosable = areas.filter((a) => a.choices.length > 1);
  const [areaKey, setAreaKey] = useState<AreaKey | "">("");
  const [level, setLevel] = useState<Level | "">("");
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const area = choosable.find((a) => a.key === areaKey);
  const levelChoices = area ? area.choices.filter((c) => c !== area.roleLevel) : [];
  const groups = [...new Set(choosable.map((a) => a.group))];

  const save = async () => {
    if (!area || !level) return;
    setSaving(true);
    try {
      await grant({ userId, area: area.key, level, expiresAt: until ? endOfLocalDay(until) : undefined, reason: reason.trim() || undefined });
      toast.success(`${area.label} set to ${LEVEL_LABELS[level]}`);
      onDone();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save that change"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Add a personal change</p>
        <Button size="icon" variant="ghost" className="size-7 cursor-pointer" onClick={onDone} aria-label="Cancel">
          <X className="size-4" />
        </Button>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Area</Label>
          <Select value={areaKey} onValueChange={(v) => { setAreaKey(v as AreaKey); setLevel(""); }}>
            <SelectTrigger className="cursor-pointer w-full"><SelectValue placeholder="Choose an area" /></SelectTrigger>
            <SelectContent>
              {groups.map((g) =>
                choosable.filter((a) => a.group === g).map((a) => (
                  <SelectItem key={a.key} value={a.key}>{a.label} · {g}</SelectItem>
                )),
              )}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Access</Label>
          <Select value={level} onValueChange={(v) => setLevel(v as Level)} disabled={!area}>
            <SelectTrigger className="cursor-pointer w-full"><SelectValue placeholder={area ? "Choose" : "Pick an area first"} /></SelectTrigger>
            <SelectContent>
              {levelChoices.map((c) => <SelectItem key={c} value={c}>{LEVEL_LABELS[c]}</SelectItem>)}
            </SelectContent>
          </Select>
          {area && <p className="text-[11px] text-muted-foreground">Their role gives {LEVEL_LABELS[area.roleLevel].toLowerCase()}.</p>}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Until (optional)</Label>
          <Input type="date" min={tomorrowLocal()} value={until} onChange={(e) => setUntil(e.target.value)} />
          <p className="text-[11px] text-muted-foreground">Leave blank to keep it until removed.</p>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Reason (optional)</Label>
          <Input value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="Covering night shift lead" />
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" className="cursor-pointer" disabled={!area || !level || saving} onClick={save}>
          {saving ? "Saving..." : "Save change"}
        </Button>
      </div>
    </div>
  );
}
