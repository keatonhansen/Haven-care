import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Pencil, Phone, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { licenseStatus, licenseText } from "@/convex/pestControlLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { LICENSE_STYLE, displayDate } from "../_lib/pest.ts";

type Props = { provider: Doc<"pest_providers">; today: string; canEdit: boolean; onEdit: () => void };

export default function ProviderCard({ provider: p, today, canEdit, onEdit }: Props) {
  const remove = useMutation(api.pestControl.removeProvider);
  const { confirm, ConfirmDialog } = useConfirm();
  const status = licenseStatus(p.licenseExpires, today);
  const Icon = p.kind === "contractor" ? ShieldCheck : UserRound;

  const onRemove = async () => {
    if (!(await confirm({ title: `Remove ${p.name}?`, description: "Past visits keep their record.", confirmLabel: "Remove", destructive: true }))) return;
    try {
      await remove({ id: p._id });
      toast.success("Provider removed");
    } catch (err) {
      toast.error(errorText(err, "Couldn't remove the provider"));
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      {ConfirmDialog}
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="w-4 h-4" /></div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{p.company ?? p.name}</p>
          <p className="text-xs text-muted-foreground truncate">
            {p.company ? p.name : "Certified employee"}{p.kind === "contractor" ? " · Licensed contractor" : ""}
          </p>
        </div>
        <Badge className={cn("shrink-0", LICENSE_STYLE[status.level])}>{licenseText(status)}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-muted-foreground">{p.kind === "contractor" ? "License" : "Certification"}</dt><dd className="font-medium break-all">{p.licenseNumber}</dd></div>
        <div><dt className="text-muted-foreground">Expires</dt><dd className="font-medium">{displayDate(p.licenseExpires)}</dd></div>
      </dl>
      <div className="flex items-center gap-1">
        {p.phone ? (
          <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"><Phone className="w-3 h-3" />{p.phone}</a>
        ) : <span />}
        {canEdit && (
          <div className="ml-auto flex gap-1">
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer" aria-label="Edit provider" onClick={onEdit}><Pencil className="w-3.5 h-3.5" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 cursor-pointer text-destructive hover:text-destructive" aria-label="Remove provider" onClick={onRemove}><Trash2 className="w-3.5 h-3.5" /></Button>
          </div>
        )}
      </div>
    </div>
  );
}
