import { useState } from "react";
import { useQuery } from "convex/react";
import { format } from "date-fns";
import { plural } from "@/lib/plural.ts";
import { AlertTriangle, CheckCircle2, PackageOpen, PenLine, Plus, Printer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ACK_LABELS, CATEGORIES, CATEGORY_LABELS } from "@/convex/belongingsLogic.ts";
import { money } from "@/convex/trustLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import AckDialog from "./ack-dialog.tsx";
import BelongingsPrint from "./belongings-print.tsx";
import ItemDialog from "./item-dialog.tsx";
import ItemRow from "./item-row.tsx";
import type { BelongingItem, BelongingsView } from "./belongings-lib.ts";

/** Itemized personal belongings, with family sign-offs at move-in, along the way, and at move-out. */
export default function BelongingsTab({ leadId }: { leadId: Id<"leads"> }) {
  const view = useQuery(api.belongings.forResident, { leadId });
  const [editing, setEditing] = useState<BelongingItem | "new" | null>(null);
  const [signing, setSigning] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  if (view === undefined) {
    return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  }
  if (view === null) {
    return <p className="text-sm text-muted-foreground">You don't have access to this resident's belongings.</p>;
  }

  const groups = CATEGORIES.map((c) => ({ c, items: view.items.filter((i) => i.category === c) })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-4">
      <div className="no-print space-y-4">
        <SummaryCard view={view} onAdd={() => setEditing("new")} onSign={() => setSigning(true)} />

        {view.items.length === 0 ? (
          <Empty className="border rounded-xl">
            <EmptyHeader>
              <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
              <EmptyTitle>No belongings logged yet</EmptyTitle>
              <EmptyDescription>Walk through the room at move-in and list anything of value or that could be mixed up: jewelry, glasses, hearing aids, furniture.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer"><Plus className="w-4 h-4" />Add first item</Button>
            </EmptyContent>
          </Empty>
        ) : (
          groups.map((g) => (
            <section key={g.c} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {CATEGORY_LABELS[g.c]} <span className="font-normal">· {g.items.length}</span>
              </h3>
              {g.items.map((i) => <ItemRow key={i._id} item={i} onEdit={() => setEditing(i)} onPhoto={setPhoto} />)}
            </section>
          ))
        )}

        {view.acks.length > 0 && <AckHistory acks={view.acks} />}
      </div>

      <BelongingsPrint view={view} />

      {editing && <ItemDialog leadId={leadId} item={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {signing && <AckDialog leadId={leadId} view={view} onClose={() => setSigning(false)} />}
      <Dialog open={photo !== null} onOpenChange={(o) => !o && setPhoto(null)}>
        <DialogContent className="sm:max-w-2xl p-2">
          <DialogTitle className="sr-only">Item photo</DialogTitle>
          {photo && <img src={photo} alt="Item" className="w-full max-h-[80vh] object-contain rounded-lg" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryCard({ view, onAdd, onSign }: { view: BelongingsView; onAdd: () => void; onSign: () => void }) {
  const { summary, acks, changedSinceAck } = view;
  const latest = acks[0];
  const stats = [
    { label: "Entries", value: String(summary.entries) },
    { label: "Pieces", value: String(summary.pieces) },
    { label: "Est. value", value: money(summary.valueCents) },
    { label: "Reviewed", value: `${summary.reviewed}/${summary.entries}` },
  ];
  const signedUp = latest && !changedSinceAck;

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stats.map((s) => (
            <div key={s.label}>
              <p className="text-xl font-semibold tabular-nums">{s.value}</p>
              <p className="text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
        {summary.entries > 0 && (
          <div className={cn(
            "flex items-start gap-2 rounded-lg p-2.5 text-sm",
            signedUp ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200",
          )}>
            {signedUp ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
            <span className="text-pretty">
              {signedUp
                ? `${ACK_LABELS[latest.kind]} signed by ${latest.signerName} on ${format(new Date(latest.signedAt), "MMM d, yyyy")}.`
                : latest
                  ? "The list changed since the last sign-off. Ask the resident or family to sign again."
                  : "Not signed yet. Have the resident or family confirm the list."}
              {summary.missing > 0 && ` ${summary.missing} item${summary.missing === 1 ? " is" : "s are"} marked missing.`}
            </span>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onAdd} disabled={view.full} className="cursor-pointer"><Plus className="w-4 h-4" />Add item</Button>
          <Button size="sm" variant="secondary" onClick={onSign} disabled={summary.entries === 0} className="cursor-pointer">
            <PenLine className="w-4 h-4" />Get sign-off
          </Button>
          <Button size="sm" variant="ghost" onClick={() => window.print()} disabled={summary.entries === 0} className="cursor-pointer">
            <Printer className="w-4 h-4" />Print
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AckHistory({ acks }: { acks: BelongingsView["acks"] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Sign-off history</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {acks.map((a) => (
          <div key={a._id} className="flex items-center gap-3">
            {a.signatureUrl && <img src={a.signatureUrl} alt={`${a.signerName}'s signature`} className="h-10 w-24 object-contain rounded bg-white border shrink-0" />}
            <div className="min-w-0 text-sm">
              <p className="font-medium truncate">{ACK_LABELS[a.kind]} · {a.signerName} <span className="text-muted-foreground font-normal">({a.relationship})</span></p>
              <p className="text-xs text-muted-foreground">
                {format(new Date(a.signedAt), "MMM d, yyyy h:mm a")} · {plural(a.itemCount, "entry", "entries")}, {money(a.valueCents)} · witnessed by {a.witnessedByName}
              </p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
