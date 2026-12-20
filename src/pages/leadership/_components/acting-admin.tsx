import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CalendarRange, Crown, Phone, Plus, Printer, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { dayLabel, errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import DesignateDialog from "./designate-dialog.tsx";

/** Who is in charge now, what's scheduled, and the history of written designations. */
export default function ActingAdmin({ locationId, myName }: { locationId: Id<"locations"> | undefined; myName: string }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.actingAdmin.overview, { locationId, today });
  const revoke = useMutation(api.actingAdmin.revoke);
  const [adding, setAdding] = useState(false);
  const [printId, setPrintId] = useState<string | null>(null);

  if (data === undefined) return <Skeleton className="h-40 w-full" />;
  if (data === null) return <p className="text-sm text-muted-foreground">Pick a community.</p>;

  const end = async (id: Id<"acting_administrators">) => {
    try { await revoke({ id }); toast.success("Designation ended"); }
    catch (err) { toast.error(errorText(err, "Couldn't end it")); }
  };
  const print = (id: string) => { setPrintId(id); setTimeout(() => { window.print(); setPrintId(null); }, 50); };
  const all = [...(data.active ? [data.active] : []), ...data.upcoming, ...data.history];
  const printing = all.find((d) => d._id === printId);

  return (
    <div className="space-y-6">
      <div className="no-print rounded-2xl border bg-card p-5 flex flex-wrap items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary grid place-items-center"><Crown className="w-6 h-6" /></div>
        <div className="flex-1 min-w-52">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">In charge today at {data.locationName}</p>
          {data.active ? (
            <>
              <p className="text-lg font-semibold">{data.active.actingName} <span className="text-sm font-normal text-muted-foreground">(acting administrator)</span></p>
              <p className="text-sm text-muted-foreground">
                Through {dayLabel(data.active.endDate)} while {data.active.absentName} is away
                {data.active.actingPhone && <> · <a href={`tel:${data.active.actingPhone}`} className="text-primary hover:underline cursor-pointer"><Phone className="inline w-3.5 h-3.5" /> {data.active.actingPhone}</a></>}
              </p>
            </>
          ) : <p className="text-lg font-semibold">The administrator <span className="text-sm font-normal text-muted-foreground">(no acting designation)</span></p>}
        </div>
        {data.canManage && <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Designate</Button>}
      </div>

      {all.length > 0 && (
        <section className="no-print space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5"><CalendarRange className="w-4 h-4 text-primary" />Designations</h3>
          <div className="rounded-xl border divide-y">
            {all.map((d) => (
              <div key={d._id} className="p-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-52">
                  <p className="text-sm font-medium">
                    {d.actingName}{d.actingTitle && <span className="font-normal text-muted-foreground"> · {d.actingTitle}</span>}
                    <Badge variant={d.state === "active" ? "default" : "secondary"} className="ml-2 text-[10px] capitalize">{d.state}</Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {dayLabel(d.startDate)} to {dayLabel(d.endDate)} · {d.absentName} away{d.reason && ` · ${d.reason}`} · signed by {d.designatedByName}
                    {d.revokedByName && ` · ended by ${d.revokedByName}`}
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="h-7 cursor-pointer" onClick={() => print(d._id)}><Printer className="w-4 h-4" />Print</Button>
                {data.canManage && (d.state === "active" || d.state === "upcoming") && (
                  <Button size="sm" variant="ghost" className="h-7 text-destructive cursor-pointer" onClick={() => end(d._id)}><X className="w-4 h-4" />End</Button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {printing && (
        <div className="print-area hidden print:block space-y-6 p-8 text-black">
          <h1 className="text-2xl font-bold">Designation of Acting Administrator</h1>
          <p>{data.locationName}</p>
          <p>
            I, {printing.designatedByName}, designate <strong>{printing.actingName}</strong>{printing.actingTitle && `, ${printing.actingTitle},`} to act as
            administrator and be in charge of the facility from <strong>{dayLabel(printing.startDate)}</strong> through <strong>{dayLabel(printing.endDate)}</strong> while
            {" "}{printing.absentName} is absent{printing.reason && ` (${printing.reason})`}.
          </p>
          {printing.actingPhone && <p>Contact: {printing.actingPhone}</p>}
          <p>Recorded {dayLabel(printing.designatedAt.slice(0, 10))}.{printing.revokedByName && ` Ended early by ${printing.revokedByName}.`}</p>
          <div className="grid grid-cols-2 gap-12 pt-12">
            <div className="border-t border-black pt-1 text-sm">Administrator signature</div>
            <div className="border-t border-black pt-1 text-sm">Acting administrator signature</div>
          </div>
        </div>
      )}

      {adding && data.locationId && <DesignateDialog locationId={data.locationId} candidates={data.candidates} myName={myName} onClose={() => setAdding(false)} />}
    </div>
  );
}
