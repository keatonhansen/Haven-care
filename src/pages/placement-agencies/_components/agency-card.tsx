import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Archive, ArchiveRestore, FileCheck2, FileWarning, Globe, Mail, Pencil, Phone, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { Agency } from "./agency-dialog.tsx";

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

type Props = { agency: Agency; canManage: boolean; onEdit: () => void; onOpen: () => void };

/** One agency: contact, fee terms and how its referrals turned out. */
export default function AgencyCard({ agency: a, canManage, onEdit, onOpen }: Props) {
  const setActive = useMutation(api.placementAgencies.setActive);
  const remove = useMutation(api.placementAgencies.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const s = a.stats;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, "Something went wrong"));
    }
  };

  const del = async () => {
    const ok = await confirm({ title: `Delete ${a.name}?`, description: "This can't be undone.", confirmLabel: "Delete", destructive: true });
    if (ok) await run(() => remove({ id: a._id }), "Agency deleted");
  };

  const stats = [
    { label: "Referrals", value: s.referrals },
    { label: "In progress", value: s.active },
    { label: "Move-ins", value: s.moveIns },
    { label: "Converted", value: `${s.conversionRate}%` },
  ];

  return (
    <Card className={a.isActive ? "" : "opacity-70"}>
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <button type="button" onClick={onOpen} className="text-left font-semibold hover:text-primary hover:underline cursor-pointer truncate max-w-full">
              {a.name}
            </button>
            <p className="text-sm text-muted-foreground">{a.feeLabel}</p>
          </div>
          <div className="flex flex-wrap justify-end gap-1">
            {a.shared && <Badge variant="secondary">All communities</Badge>}
            {!a.isActive && <Badge variant="secondary">Archived</Badge>}
          </div>
        </div>

        <div className="space-y-1 text-sm">
          {a.contactName && <p>{a.contactName}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            {a.phone && <a href={`tel:${a.phone}`} className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"><Phone className="size-3.5" />{a.phone}</a>}
            {a.email && <a href={`mailto:${a.email}`} className="inline-flex items-center gap-1 hover:text-primary cursor-pointer truncate"><Mail className="size-3.5" />{a.email}</a>}
            {a.website && <a href={a.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"><Globe className="size-3.5" />Website</a>}
          </div>
          <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            {a.contractOnFile ? <><FileCheck2 className="size-3.5 text-green-700" />Agreement on file</> : <><FileWarning className="size-3.5 text-amber-700" />No signed agreement on file</>}
          </p>
        </div>

        <button type="button" onClick={onOpen} className="grid w-full grid-cols-4 gap-2 rounded-lg bg-muted/50 p-2 text-center cursor-pointer hover:bg-muted">
          {stats.map((x) => (
            <div key={x.label}>
              <p className="text-lg font-semibold tabular-nums">{x.value}</p>
              <p className="text-[11px] text-muted-foreground">{x.label}</p>
            </div>
          ))}
        </button>

        {s.feesOwed > 0 && (
          <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            {s.feesOwed} referral fee{s.feesOwed === 1 ? "" : "s"} not marked paid{s.feesOwedCents ? ` (${usd(s.feesOwedCents)})` : ""}
          </p>
        )}

        {canManage && (
          <div className="flex flex-wrap justify-end gap-1 border-t pt-2">
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={onEdit}><Pencil className="size-3.5" />Edit</Button>
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => run(() => setActive({ id: a._id, isActive: !a.isActive }), a.isActive ? "Agency archived" : "Agency restored")}>
              {a.isActive ? <><Archive className="size-3.5" />Archive</> : <><ArchiveRestore className="size-3.5" />Restore</>}
            </Button>
            {s.referrals === 0 && (
              <Button size="sm" variant="ghost" className="cursor-pointer text-destructive hover:text-destructive" onClick={del}><Trash2 className="size-3.5" />Delete</Button>
            )}
          </div>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}
