import { useState } from "react";
import { useMutation } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, Building2, Download, Pill, Receipt, Settings2, Stethoscope, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { STATUS_LABELS, type SystemKey } from "@/convex/integrationsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { STATUS_TONE, type SystemRow } from "../_lib/types.ts";

const ICONS: Record<SystemKey, LucideIcon> = { billing: Receipt, pharmacy: Pill, providers: Stethoscope, vendors: Building2 };

type Props = { system: SystemRow; locationId: Id<"locations">; canManage: boolean; onSetUp: () => void };

/** One outside system: which software, where setup stands, and the on/off switch. */
export default function SystemCard({ system, locationId, canManage, onSetUp }: Props) {
  const setEnabled = useMutation(api.integrations.setEnabled);
  const [busy, setBusy] = useState(false);
  const Icon = ICONS[system.key];
  const s = system.state;

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    try {
      await setEnabled({ locationId, system: system.key, enabled });
      toast.success(`${system.label} turned ${enabled ? "on" : "off"}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't change this connection"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <Icon className="size-4 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <CardTitle className="text-base">{system.label}</CardTitle>
          <CardDescription className="text-xs truncate">{s?.vendorName ?? system.description}</CardDescription>
        </div>
        <span className={cn("rounded px-2 py-0.5 text-[11px] font-medium shrink-0", STATUS_TONE[system.status])}>
          {STATUS_LABELS[system.status]}
        </span>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {s?.lastError && (
          <div className="flex gap-2 rounded-md bg-red-50 p-2 text-xs text-red-800">
            <AlertTriangle className="size-3.5 shrink-0 mt-0.5" /> <span className="min-w-0 break-words">{s.lastError}</span>
          </div>
        )}
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Will share</dt>
          <dd className="min-w-0">{system.sends}</dd>
          <dt className="text-muted-foreground">Last sync</dt>
          <dd>{s?.lastSyncAt ? formatDistanceToNow(new Date(s.lastSyncAt), { addSuffix: true }) : "Never"}</dd>
          {s?.contactName && (
            <>
              <dt className="text-muted-foreground">Contact</dt>
              <dd className="min-w-0 truncate">{s.contactName}{s.contactEmail ? ` · ${s.contactEmail}` : ""}</dd>
            </>
          )}
        </dl>
        {system.nextStep && (
          <p className="flex items-start gap-1.5 rounded-md bg-muted/60 p-2 text-xs">
            <ArrowRight className="size-3.5 shrink-0 mt-0.5 text-primary" />
            <span><span className="font-medium">Next:</span> {system.nextStep}</span>
          </p>
        )}
        {system.key === "billing" && (
          <Link to="/billing?tab=accounting" className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline underline-offset-2 cursor-pointer">
            <Download className="size-3.5" /> Month-end export and customer IDs
          </Link>
        )}
        {system.key === "pharmacy" && (
          <Link to="/pharmacy-orders?tab=pharmacy" className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline underline-offset-2 cursor-pointer">
            <Download className="size-3.5" /> Order sheets, med list check and patient IDs
          </Link>
        )}
        {system.key === "providers" && (
          <Link to="/outside-appointments?tab=providers" className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline underline-offset-2 cursor-pointer">
            <Download className="size-3.5" /> Resident summaries, schedule import and patient IDs
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {canManage && (
            <Button size="sm" variant={s?.vendorName ? "secondary" : "default"} className="cursor-pointer" onClick={onSetUp}>
              <Settings2 className="size-3.5" /> {s?.vendorName ? "Edit setup" : "Set up"}
            </Button>
          )}
          {s?.vendorName && (
            <label className={cn("ml-auto flex items-center gap-2 text-xs", canManage && "cursor-pointer")}>
              <Switch checked={s.enabled} disabled={!canManage || busy} onCheckedChange={toggle} className="cursor-pointer" />
              {s.enabled ? "On" : "Off"}
            </label>
          )}
        </div>
        {system.updatedByName && system.updatedAt && (
          <p className="text-[11px] text-muted-foreground">
            Updated by {system.updatedByName} {formatDistanceToNow(new Date(system.updatedAt), { addSuffix: true })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
