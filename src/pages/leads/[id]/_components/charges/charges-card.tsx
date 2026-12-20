import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { Ban, Plus, ShoppingBag } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { CHARGE_CATEGORIES, formatCents } from "@/convex/chargeLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import PostChargeDialog from "./post-charge-dialog.tsx";

type Charge = Doc<"resident_charges">;

function ChargeRow({ c, onVoid }: { c: Charge; onVoid?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <div className="flex-1 min-w-0 basis-48">
        <p className={`text-sm font-medium ${c.status === "void" ? "line-through text-muted-foreground" : ""}`}>
          {c.description}
          <span className="font-normal text-muted-foreground"> · {c.quantity} {c.unit} × {formatCents(c.unitPriceCents)}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {format(parseISO(c.serviceDate), "MMM d, yyyy")} · {CHARGE_CATEGORIES[c.category]} · {c.postedByName}
          {c.note ? ` · ${c.note}` : ""}
          {c.status === "void" && c.voidReason ? ` · Voided: ${c.voidReason}` : ""}
        </p>
      </div>
      {c.status === "billed" && <Badge variant="secondary">Invoiced</Badge>}
      <span className="text-sm font-semibold tabular-nums">{formatCents(c.amountCents)}</span>
      {onVoid && (
        <Button size="sm" variant="ghost" onClick={onVoid} className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive cursor-pointer" aria-label="Void charge">
          <Ban className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );
}

/** Extras posted to a resident: everyone who provides a service can post; billing reviews and voids. */
export default function ChargesCard({ leadId, residentName }: { leadId: Id<"leads">; residentName: string }) {
  const data = useQuery(api.charges.listForResident, { leadId });
  const voidCharge = useMutation(api.charges.voidCharge);
  const [posting, setPosting] = useState(false);
  const [voiding, setVoiding] = useState<Charge | null>(null);
  const [reason, setReason] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  if (data === undefined) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (data === null) return null;

  const confirmVoid = async () => {
    if (!voiding) return;
    try {
      await voidCharge({ id: voiding._id, reason });
      toast.success("Charge voided");
      setVoiding(null);
      setReason("");
    } catch (err) {
      toast.error(errorText(err, "Couldn't void the charge"));
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" />Extra charges
            {data.unbilled.length > 0 && <Badge variant="secondary">{formatCents(data.unbilledCents)} not yet invoiced</Badge>}
          </CardTitle>
          <Button size="sm" onClick={() => setPosting(true)} className="gap-1.5 text-xs cursor-pointer">
            <Plus className="w-3.5 h-3.5" />Post charge
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pb-4 space-y-3">
        {data.unbilled.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ShoppingBag /></EmptyMedia>
              <EmptyTitle className="text-sm">No pending charges</EmptyTitle>
              <EmptyDescription>Post rides, guest meals, briefs, a replacement key and other extras here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="rounded-lg border divide-y">
            {data.unbilled.map((c) => <ChargeRow key={c._id} c={c} onVoid={data.canManage ? () => setVoiding(c) : undefined} />)}
          </div>
        )}
        {data.canManage && data.history.length > 0 && (
          <div className="space-y-2">
            <Button size="sm" variant="ghost" onClick={() => setShowHistory((s) => !s)} className="h-7 text-xs cursor-pointer">
              {showHistory ? "Hide" : "Show"} invoiced and voided charges ({data.history.length})
            </Button>
            {showHistory && <div className="rounded-lg border divide-y">{data.history.map((c) => <ChargeRow key={c._id} c={c} />)}</div>}
          </div>
        )}
      </CardContent>

      <PostChargeDialog leadId={leadId} locationId={data.locationId} residentName={residentName} open={posting} onOpenChange={setPosting} />

      <Dialog open={!!voiding} onOpenChange={(o) => { if (!o) { setVoiding(null); setReason(""); } }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Void this charge?</DialogTitle>
            <DialogDescription>{voiding?.description} · {voiding ? formatCents(voiding.amountCents) : ""}. It stays in the history but won&apos;t be billed.</DialogDescription>
          </DialogHeader>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. posted to wrong resident" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setVoiding(null)} className="cursor-pointer">Keep</Button>
            <Button variant="destructive" onClick={confirmVoid} disabled={!reason.trim()} className="cursor-pointer">Void charge</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
