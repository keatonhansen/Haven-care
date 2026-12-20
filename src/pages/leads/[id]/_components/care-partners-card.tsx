import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { BriefcaseMedical, Phone, Plus, Trash2, UserMinus } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { displayDate, localToday } from "@/lib/day.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Info = NonNullable<FunctionReturnType<typeof api.carePartners.forLead>>;
type Link_ = Info["current"][number];

/** The home health, hospice, physicians, pharmacies and therapists serving this resident. */
export default function CarePartnersCard({ lead }: { lead: Doc<"leads"> }) {
  const info = useQuery(api.carePartners.forLead, { leadId: lead._id });
  const [adding, setAdding] = useState(false);
  const [showPast, setShowPast] = useState(false);
  if (info === undefined) return <Skeleton className="h-32 w-full" />;
  if (info === null) return null;

  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-sm"><BriefcaseMedical className="size-4 text-primary" />Care partners</CardTitle>
        {info.canEdit && !adding && (
          <Button size="sm" variant="ghost" className="h-7 cursor-pointer" onClick={() => setAdding(true)}><Plus className="size-3.5" />Link partner</Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {adding && <AddPartner leadId={lead._id} locationId={lead.locationId} onDone={() => setAdding(false)} />}
        {info.current.length === 0 && !adding && (
          <p className="text-muted-foreground">
            No partners linked.{" "}
            <Link to="/care-partners" className="text-primary hover:underline cursor-pointer">See the directory</Link>
          </p>
        )}
        {info.current.map((p) => <PartnerRow key={p._id} link={p} canEdit={info.canEdit} />)}
        {info.past.length > 0 && (
          <div className="pt-1">
            <button type="button" className="text-xs text-muted-foreground hover:text-primary hover:underline cursor-pointer" onClick={() => setShowPast((s) => !s)}>
              {showPast ? "Hide" : "Show"} {info.past.length} past partner{info.past.length === 1 ? "" : "s"}
            </button>
            {showPast && <div className="mt-2 space-y-2">{info.past.map((p) => <PartnerRow key={p._id} link={p} canEdit={false} />)}</div>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PartnerRow({ link: p, canEdit }: { link: Link_; canEdit: boolean }) {
  const end = useMutation(api.carePartners.endAssignment);
  const remove = useMutation(api.carePartners.removeAssignment);
  const { confirm, ConfirmDialog } = useConfirm();
  const details = [p.role, p.startedOn && `Since ${displayDate(p.startedOn)}`, p.endedOn && `Ended ${displayDate(p.endedOn)}`].filter(Boolean);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, "Something went wrong"));
    }
  };

  const stop = async () => {
    const ok = await confirm({ title: `${p.name} no longer serves them?`, description: "It moves to past partners with today's date.", confirmLabel: "Mark ended" });
    if (ok) await run(() => end({ id: p._id, endedOn: localToday() }), "Marked as ended");
  };
  const del = async () => {
    const ok = await confirm({ title: `Remove ${p.name}?`, description: "Use this only if it was linked by mistake. No history is kept.", confirmLabel: "Remove", destructive: true });
    if (ok) await run(() => remove({ id: p._id }), "Partner removed");
  };

  return (
    <div className={p.endedOn ? "rounded-lg border p-2.5 opacity-75" : "rounded-lg border p-2.5"}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">{p.typeLabel}</Badge>
            <span className="font-medium truncate">{p.name}</span>
          </div>
          {details.length > 0 && <p className="text-xs text-muted-foreground pt-1">{details.join(" · ")}</p>}
          {(p.phone || p.contactName) && (
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground pt-0.5">
              {p.contactName && <span>{p.contactName}</span>}
              {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"><Phone className="size-3" />{p.phone}</a>}
              {p.fax && <span>Fax {p.fax}</span>}
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex shrink-0">
            <Button size="icon" variant="ghost" className="size-7 cursor-pointer" onClick={stop} aria-label={`Mark ${p.name} as ended`} title="No longer serves them">
              <UserMinus className="size-3.5" />
            </Button>
            <Button size="icon" variant="ghost" className="size-7 cursor-pointer text-muted-foreground hover:text-destructive" onClick={del} aria-label={`Remove ${p.name}`} title="Linked by mistake">
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
      {ConfirmDialog}
    </div>
  );
}

type AddProps = { leadId: Id<"leads">; locationId: Id<"locations"> | undefined; onDone: () => void };

function AddPartner({ leadId, locationId, onDone }: AddProps) {
  const options = useQuery(api.carePartners.options, { locationId });
  const assign = useMutation(api.carePartners.assign);
  const [partnerId, setPartnerId] = useState("");
  const [role, setRole] = useState("");
  const [startedOn, setStartedOn] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const picked = options?.find((o) => o._id === partnerId);
    if (!picked) return toast.error("Pick a partner");
    setSaving(true);
    try {
      await assign({ leadId, partnerId: picked._id, role: role || undefined, startedOn: startedOn || undefined });
      toast.success(`${picked.name} linked`);
      onDone();
    } catch (e) {
      toast.error(errorText(e, "Couldn't link the partner"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-lg bg-muted/40 p-3">
      <div className="space-y-1.5">
        <Label className="text-xs">Partner</Label>
        <Select value={partnerId} onValueChange={setPartnerId}>
          <SelectTrigger className="w-full cursor-pointer"><SelectValue placeholder={options === undefined ? "Loading..." : "Pick a partner"} /></SelectTrigger>
          <SelectContent>
            {(options ?? []).map((o) => <SelectItem key={o._id} value={o._id}>{o.name} · {o.typeLabel}</SelectItem>)}
          </SelectContent>
        </Select>
        {options?.length === 0 && (
          <p className="text-[11px] text-muted-foreground">No partners yet. Add them on the <Link to="/care-partners" className="text-primary hover:underline">Care Partners</Link> page.</p>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="cp-role">What they do (optional)</Label>
          <Input id="cp-role" value={role} maxLength={120} onChange={(e) => setRole(e.target.value)} placeholder="PT 2x/week" />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="cp-start">Since (optional)</Label>
          <Input id="cp-start" type="date" max={localToday()} value={startedOn} onChange={(e) => setStartedOn(e.target.value)} />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" className="cursor-pointer" onClick={onDone}>Cancel</Button>
        <Button size="sm" className="cursor-pointer" disabled={saving || !partnerId} onClick={save}>{saving ? "Saving..." : "Link partner"}</Button>
      </div>
    </div>
  );
}
