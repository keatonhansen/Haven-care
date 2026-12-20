import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Globe, Mail, MapPin, Pencil, Phone, Printer, Trash2, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { Partner } from "./partner-dialog.tsx";

type Props = { partner: Partner; canManage: boolean; onEdit: () => void; onOpen: () => void };

/** One partner: what it is, how to reach it, and how many residents it serves. */
export default function PartnerCard({ partner: p, canManage, onEdit, onOpen }: Props) {
  const setActive = useMutation(api.carePartners.setActive);
  const remove = useMutation(api.carePartners.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const served = p.counts.current + p.counts.past;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, "Something went wrong"));
    }
  };

  const del = async () => {
    const ok = await confirm({ title: `Delete ${p.name}?`, description: "This can't be undone.", confirmLabel: "Delete", destructive: true });
    if (ok) await run(() => remove({ id: p._id }), "Partner deleted");
  };

  return (
    <Card className={p.isActive ? "gap-3" : "gap-3 opacity-70"}>
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <button type="button" onClick={onOpen} className="block text-left font-semibold hover:text-primary hover:underline cursor-pointer truncate max-w-full">
              {p.name}
            </button>
            {p.contactName && <p className="text-sm text-muted-foreground truncate">{p.contactName}</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-1 shrink-0">
            <Badge variant="secondary">{p.typeLabel}</Badge>
            {p.shared && <Badge variant="secondary">All communities</Badge>}
            {!p.isActive && <Badge variant="secondary">Archived</Badge>}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"><Phone className="size-3.5" />{p.phone}</a>}
          {p.fax && <span className="inline-flex items-center gap-1"><Printer className="size-3.5" />Fax {p.fax}</span>}
          {p.email && <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1 hover:text-primary cursor-pointer truncate"><Mail className="size-3.5" />{p.email}</a>}
          {p.website && <a href={p.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"><Globe className="size-3.5" />Website</a>}
        </div>
        {p.address && <p className="flex items-start gap-1 text-xs text-muted-foreground"><MapPin className="size-3.5 mt-0.5 shrink-0" />{p.address}</p>}

        <button type="button" onClick={onOpen} className="flex w-full items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm cursor-pointer hover:bg-muted">
          <span className="inline-flex items-center gap-2"><Users className="size-4 text-primary" />
            <span><span className="font-semibold tabular-nums">{p.counts.current}</span> resident{p.counts.current === 1 ? "" : "s"} now</span>
          </span>
          {p.counts.past > 0 && <span className="text-xs text-muted-foreground">{p.counts.past} before</span>}
        </button>

        {canManage && (
          <div className="flex flex-wrap justify-end gap-1 border-t pt-2">
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={onEdit}><Pencil className="size-3.5" />Edit</Button>
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => run(() => setActive({ id: p._id, isActive: !p.isActive }), p.isActive ? "Partner archived" : "Partner restored")}>
              {p.isActive ? <><Archive className="size-3.5" />Archive</> : <><ArchiveRestore className="size-3.5" />Restore</>}
            </Button>
            {served === 0 && (
              <Button size="sm" variant="ghost" className="cursor-pointer text-destructive hover:text-destructive" onClick={del}><Trash2 className="size-3.5" />Delete</Button>
            )}
          </div>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}
