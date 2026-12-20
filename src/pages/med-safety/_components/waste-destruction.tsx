import { useState } from "react";
import { useQuery } from "convex/react";
import { CheckCircle2, ClipboardCheck, FileText, Pill, Plus, Trash2, Truck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { WASTE_KINDS, labelOf } from "@/convex/medWasteLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { dayLabel, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import DestructionDialog from "./destruction-dialog.tsx";
import PickupDialog from "./pickup-dialog.tsx";
import AuditDialog from "./audit-dialog.tsx";
import { monthLabel } from "../_lib/month.ts";

type Open = { kind: "destroy" } | { kind: "pickup" } | { kind: "audit"; month: string; entries: number } | null;

function Section({ title, icon: Icon, action, children }: { title: string; icon: typeof Pill; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold flex items-center gap-1.5"><Icon className="w-4 h-4 text-primary" />{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Witnessed medication destruction, sharps and medical waste pickups, and the monthly audit. */
export default function WasteDestruction({ myName }: { myName: string }) {
  const { homeId, choose } = useHomeCommunity();
  const [today] = useState(todayLocal);
  const data = useQuery(api.medWaste.overview, { locationId: homeId ?? undefined, today });
  const [open, setOpen] = useState<Open>(null);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>;
  if (data === null) return null;
  if (!data.canEdit) return <p className="text-sm text-muted-foreground">Medication destruction is recorded by med-passing staff and nurses.</p>;
  const locId = data.locationId;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <CommunityPicker value={locId ?? null} onChange={choose} />
        <p className="flex-1 min-w-60 text-sm text-muted-foreground">Every destroyed medication needs two signatures. Controlled substances need a nurse or pharmacist as the witness.</p>
      </div>
      {!locId ? <p className="text-sm text-muted-foreground">Pick a community.</p> : (
        <>
          <Section title="Monthly audit" icon={ClipboardCheck}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.months.map((m) => {
                const due = !m.audit && !m.current && m.entries > 0;
                return (
                <div key={m.month} className={cn("rounded-xl border p-3 space-y-1", due && "border-amber-300/70 bg-amber-50/60")}>
                  <div className="flex items-center gap-2">
                    <p className="flex-1 text-sm font-medium">{monthLabel(m.month)}</p>
                    {m.audit ? <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      : m.current ? <span className="text-xs text-muted-foreground">In progress</span>
                      : due ? <span className="text-xs font-medium text-amber-700">Needs audit</span>
                      : <span className="text-xs text-muted-foreground">Nothing to audit</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">{m.entries} destruction{m.entries === 1 ? "" : "s"}{m.entries >= 100 ? "+" : ""}</p>
                  {m.audit ? (
                    <p className="text-xs text-muted-foreground">
                      {m.audit.auditorName} & {m.audit.secondAuditorName} · {dayLabel(m.audit.auditedOn)}
                      {(!m.audit.allComplete || !m.audit.storageSecure) && <span className="block text-amber-700 dark:text-amber-400">Issues noted: {m.audit.findings}</span>}
                    </p>
                  ) : due && data.canAudit && (
                    <Button size="sm" variant="ghost" className="h-7 -ml-2 cursor-pointer" onClick={() => setOpen({ kind: "audit", month: m.month, entries: m.entries })}>Sign audit</Button>
                  )}
                </div>
                );
              })}
            </div>
          </Section>

          <Section title="Destruction log" icon={Trash2}
            action={<Button size="sm" onClick={() => setOpen({ kind: "destroy" })} className="cursor-pointer"><Plus className="w-4 h-4" />Record destruction</Button>}>
            {data.destructions.length === 0 ? (
              <Empty className="border rounded-xl">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Pill /></EmptyMedia>
                  <EmptyTitle>No destructions recorded</EmptyTitle>
                  <EmptyDescription>Record discontinued, expired or wasted medications as you destroy them.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="rounded-xl border divide-y">
                {data.destructions.map((d) => (
                  <div key={d._id} className="p-3 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-52">
                      <p className="text-sm font-medium">
                        {d.medName} · {d.quantity}
                        {d.isControlled && <Badge variant="destructive" className="ml-2 text-[10px]">Controlled</Badge>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {dayLabel(d.destroyedOn)} · {d.residentName ?? "House stock"} · {d.reason}{d.rxNumber && ` · Rx ${d.rxNumber}`}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground text-right">
                      {d.destroyedByName}<br />Witness: {d.witnessName}{d.witnessTitle && `, ${d.witnessTitle}`}
                      {d.secondWitnessName && <><br />2nd witness: {d.secondWitnessName}{d.secondWitnessTitle && `, ${d.secondWitnessTitle}`}</>}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Sharps & medical waste pickups" icon={Truck}
            action={<Button size="sm" variant="secondary" onClick={() => setOpen({ kind: "pickup" })} className="cursor-pointer"><Plus className="w-4 h-4" />Record pickup</Button>}>
            {data.pickups.length === 0 ? (
              <p className="text-sm text-muted-foreground rounded-xl border p-4">No pickups recorded yet. Keep the hauler's manifest for each one.</p>
            ) : (
              <div className="rounded-xl border divide-y">
                {data.pickups.map((p) => (
                  <div key={p._id} className="p-3 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-52">
                      <p className="text-sm font-medium">{labelOf(WASTE_KINDS, p.kind)}</p>
                      <p className="text-xs text-muted-foreground">
                        {dayLabel(p.pickupDate)} · {p.hauler} · {p.containers} container{p.containers === 1 ? "" : "s"}
                        {p.weightLbs !== null && ` · ${p.weightLbs} lbs`}{p.manifestNumber && ` · #${p.manifestNumber}`}
                      </p>
                    </div>
                    {p.manifestUrl && (
                      <a href={p.manifestUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer">
                        <FileText className="w-3.5 h-3.5" />Manifest
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          {open?.kind === "destroy" && <DestructionDialog locationId={locId} myName={myName} onClose={() => setOpen(null)} />}
          {open?.kind === "pickup" && <PickupDialog locationId={locId} onClose={() => setOpen(null)} />}
          {open?.kind === "audit" && <AuditDialog locationId={locId} month={open.month} entries={open.entries} onClose={() => setOpen(null)} />}
        </>
      )}
    </div>
  );
}
