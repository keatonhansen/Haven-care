import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Pencil, Phone, PhoneCall, Plus, Printer, Siren, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CALL_SECTIONS, STANDARD_NUMBERS, dialable, type CallSection } from "@/convex/callListLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import CallEntryDialog, { type CallEntry } from "./call-entry-dialog.tsx";

function PhoneLink({ phone, big }: { phone: string; big?: boolean }) {
  const dial = dialable(phone);
  if (!dial) return <span>{phone}</span>;
  return (
    <a href={`tel:${dial}`} className={cn("inline-flex items-center gap-1.5 rounded-lg font-medium text-primary hover:bg-primary/10 cursor-pointer tabular-nums",
      big ? "px-3 py-2 text-base" : "px-2 py-1 text-sm")}>
      <PhoneCall className={big ? "w-4 h-4" : "w-3.5 h-3.5"} />{phone}
    </a>
  );
}

/** The community's emergency call down list: posted numbers plus the ordered staff phone tree. */
export default function CallList({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const data = useQuery(api.callList.list, { locationId });
  const move = useMutation(api.callList.move);
  const remove = useMutation(api.callList.remove);
  const [editing, setEditing] = useState<{ section: CallSection; entry: CallEntry | null } | null>(null);

  if (data === undefined) return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>;
  if (data === null) return <p className="text-sm text-muted-foreground">Pick a community.</p>;

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); } catch (err) { toast.error(errorText(err, "Couldn't save")); }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-60 text-sm text-muted-foreground">
          In an emergency, call 911 first, then work down the staff call tree until someone answers.
          {data.lastUpdated && ` Last updated by ${data.lastUpdated.by} on ${new Date(data.lastUpdated.at).toLocaleDateString()}.`}
        </p>
        <Button size="sm" variant="secondary" onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print to post</Button>
      </div>

      <div className="print-area space-y-6 print:p-8 print:text-black">
        <h2 className="hidden print:block text-2xl font-bold">Emergency Call Down List · {data.locationName}</h2>
        {data.address && <p className="hidden print:block">{data.address}{data.locationPhone && ` · ${data.locationPhone}`}</p>}

        <div className="grid gap-2 sm:grid-cols-2">
          {STANDARD_NUMBERS.map((n) => (
            <div key={n.phone} className="rounded-xl border border-red-300/70 bg-red-50/60 p-3 flex items-center gap-3">
              <Siren className="w-5 h-5 text-red-700 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">{n.name}</p>
                <p className="text-xs text-muted-foreground">{n.role}</p>
              </div>
              <PhoneLink phone={n.phone} big />
            </div>
          ))}
        </div>

        {CALL_SECTIONS.map((s) => {
          const rows = data.entries.filter((e) => e.section === s.key);
          return (
            <section key={s.key} className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <h3 className="text-sm font-semibold">{s.label}</h3>
                  <p className="text-xs text-muted-foreground">{s.hint}</p>
                </div>
                {data.canManage && (
                  <Button size="sm" variant="ghost" className="no-print cursor-pointer" onClick={() => setEditing({ section: s.key, entry: null })}>
                    <Plus className="w-4 h-4" />Add
                  </Button>
                )}
              </div>
              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-xl border p-4">
                  {s.key === "staff" ? "No one on the call tree yet. Add the administrator, DON and on-call nurse first." : "Add the nearest hospital, your pharmacy, the physician on call and your utility companies."}
                </p>
              ) : (
                <ol className="rounded-xl border divide-y">
                  {rows.map((e, i) => (
                    <li key={e._id} className="p-3 flex flex-wrap items-center gap-2">
                      {s.key === "staff" && <span className="w-7 h-7 shrink-0 rounded-full bg-primary/10 text-primary text-sm font-semibold grid place-items-center">{i + 1}</span>}
                      <div className="flex-1 min-w-44">
                        <p className="text-sm font-medium">{e.name}{e.role && <span className="font-normal text-muted-foreground"> · {e.role}</span>}</p>
                        {e.notes && <p className="text-xs text-muted-foreground">{e.notes}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <PhoneLink phone={e.phone} />
                        {e.altPhone && <span className="inline-flex items-center text-xs text-muted-foreground"><Phone className="w-3 h-3 mr-1" /><PhoneLink phone={e.altPhone} /></span>}
                      </div>
                      {data.canManage && (
                        <div className="no-print flex items-center">
                          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Move up" disabled={i === 0} onClick={() => act(() => move({ id: e._id, direction: "up" }))}><ArrowUp className="w-4 h-4" /></Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => act(() => move({ id: e._id, direction: "down" }))}><ArrowDown className="w-4 h-4" /></Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 cursor-pointer" aria-label="Edit" onClick={() => setEditing({ section: s.key, entry: e })}><Pencil className="w-4 h-4" /></Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive cursor-pointer" aria-label="Remove" onClick={() => act(() => remove({ id: e._id }))}><Trash2 className="w-4 h-4" /></Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>

      {editing && data.locationId && (
        <CallEntryDialog locationId={data.locationId} section={editing.section} entry={editing.entry} staff={data.staff} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
