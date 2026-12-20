import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Phone, Plus, Printer, ShieldCheck, Wrench } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import {
  ASSET_STATUSES, CATEGORY_LABELS, EVENT_LABELS, STATUS_LABELS, warrantyState, type AssetStatus,
} from "@/convex/assetLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { dayLabel, errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import AssetDialog from "../_components/asset-dialog.tsx";
import LabelsDialog from "../_components/labels-dialog.tsx";
import LogDialog from "../_components/log-dialog.tsx";
import { STATUS_TONE, dollars } from "../_lib/status.ts";

const WARRANTY_TEXT = { none: "No warranty on file", active: "Under warranty", expiring: "Warranty ending soon", expired: "Warranty expired" } as const;

function StatusDialog({ id, to, onClose }: { id: Doc<"assets">["_id"]; to: AssetStatus; onClose: () => void }) {
  const setStatus = useMutation(api.assets.setStatus);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await setStatus({ id, status: to, reason: reason.trim() || undefined, date: todayLocal() });
      toast.success(`Marked ${STATUS_LABELS[to].toLowerCase()}`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't change the status"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Mark {STATUS_LABELS[to].toLowerCase()}</DialogTitle></DialogHeader>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={to === "in_service" ? "What fixed it (optional)" : "What's wrong or why"} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy || (to !== "in_service" && !reason.trim())} className="cursor-pointer">{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssetDetailInner({ id }: { id: string }) {
  const asset = useQuery(api.assets.get, { id });
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [statusTo, setStatusTo] = useState<AssetStatus | null>(null);

  if (asset === undefined) return <div className="space-y-3"><Skeleton className="h-32" /><Skeleton className="h-48" /></div>;
  if (asset === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Wrench /></EmptyMedia>
          <EmptyTitle>Asset not found</EmptyTitle>
          <EmptyDescription>This tag isn't in your community's register, or you don't have access to it.</EmptyDescription>
        </EmptyHeader>
        <Button asChild size="sm"><Link to="/assets">Back to asset tags</Link></Button>
      </Empty>
    );
  }
  const w = warrantyState(asset.warrantyEnds, todayLocal());
  const statuses = ASSET_STATUSES.filter((s) => s !== asset.status && (asset.canManage || s !== "retired"));
  const facts = [
    ["Category", CATEGORY_LABELS[asset.category]], ["Where", asset.area], ["Manufacturer", asset.manufacturer], ["Model", asset.model],
    ["Serial", asset.serialNumber], ["Purchased", asset.purchaseDate && dayLabel(asset.purchaseDate)],
    ["Cost", asset.costCents !== undefined ? dollars(asset.costCents) : null], ["Spent on repairs", asset.spentCents ? dollars(asset.spentCents) : null],
  ].filter((f): f is [string, string] => !!f[1]);

  return (
    <div className="space-y-5">
      <Link to="/assets" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground cursor-pointer"><ArrowLeft className="w-4 h-4" />Asset tags</Link>
      <div className="rounded-2xl border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-sm font-semibold text-primary">{asset.tag}</p>
            <h1 className="text-2xl font-bold">{asset.name}</h1>
            <span className={cn("inline-block mt-1 text-xs font-medium rounded-full px-2 py-0.5", STATUS_TONE[asset.status])}>{STATUS_LABELS[asset.status]}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {asset.canEdit && <Button size="sm" onClick={() => setLogging(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log work</Button>}
            {asset.canManage && <Button size="sm" variant="secondary" onClick={() => setEditing(true)} className="cursor-pointer"><Pencil className="w-4 h-4" />Edit</Button>}
            <Button size="sm" variant="ghost" onClick={() => setPrinting(true)} className="cursor-pointer"><Printer className="w-4 h-4" />Tag</Button>
          </div>
        </div>
        {asset.photoUrl && <img src={asset.photoUrl} alt={asset.name} className="rounded-xl max-h-64 object-cover" />}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          {facts.map(([k, val]) => (
            <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate">{val}</dd></div>
          ))}
        </dl>
        <div className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm",
          w === "expiring" || w === "expired" ? "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" : "bg-muted/60")}>
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{WARRANTY_TEXT[w]}{asset.warrantyEnds && ` · ${w === "expired" ? "ended" : "ends"} ${dayLabel(asset.warrantyEnds)}`}</span>
        </div>
        {asset.vendorName && (
          <div className="flex items-center gap-2 text-sm">
            <Wrench className="w-4 h-4 text-muted-foreground" />Serviced by <span className="font-medium">{asset.vendorName}</span>
            {asset.vendorPhone && <a href={`tel:${asset.vendorPhone}`} className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"><Phone className="w-3.5 h-3.5" />{asset.vendorPhone}</a>}
          </div>
        )}
        {asset.notes && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{asset.notes}</p>}
        {asset.canEdit && statuses.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {statuses.map((s) => (
              <Button key={s} size="sm" variant="ghost" onClick={() => setStatusTo(s)} className="h-8 cursor-pointer">Mark {STATUS_LABELS[s].toLowerCase()}</Button>
            ))}
          </div>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">History</h2>
        {asset.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No repairs or service logged yet.</p>
        ) : (
          <ol className="relative border-l ml-2 space-y-4">
            {asset.events.map((e) => (
              <li key={e._id} className="pl-4">
                <span className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full border-2 border-background bg-primary" />
                <p className="text-xs text-muted-foreground">{dayLabel(e.date)} · {EVENT_LABELS[e.kind]} · {e.byName}</p>
                <p className="text-sm">{e.summary}</p>
                <p className="text-xs text-muted-foreground">
                  {e.costCents !== null && dollars(e.costCents)}
                  {e.workOrder && <>{e.costCents !== null && " · "}<Link to="/work-orders" className="text-primary hover:underline cursor-pointer">Work order {e.workOrder.status.replace("_", " ")}</Link></>}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {editing && <AssetDialog asset={asset} onClose={() => setEditing(false)} />}
      {logging && <LogDialog assetId={asset._id} onClose={() => setLogging(false)} />}
      {printing && <LabelsDialog assets={[{ _id: asset._id, tag: asset.tag, name: asset.name }]} community={asset.locationName} onClose={() => setPrinting(false)} />}
      {statusTo && <StatusDialog id={asset._id} to={statusTo} onClose={() => setStatusTo(null)} />}
    </div>
  );
}

export default function AssetDetailPage() {
  const { id } = useParams();
  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto">
      <AuthLoading><Skeleton className="h-64 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to see this equipment's history.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated>{id && <AssetDetailInner id={id} />}</Authenticated>
    </div>
  );
}
