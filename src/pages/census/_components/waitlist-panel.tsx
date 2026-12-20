import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, CalendarClock, ListOrdered, Mail, Pencil, Phone, Plus, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ROOM_TYPE_LABELS } from "@/convex/availabilityLogic.ts";
import { money } from "@/convex/trustLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { NOTICE_BADGE, type WaitlistRow } from "../_lib/board.ts";
import { cn } from "@/lib/utils.ts";
import EntryDialog from "./entry-dialog.tsx";
import { OfferDialog, RemoveDialog } from "./waitlist-dialogs.tsx";
import OfferEmailDialog from "./offer-email-dialog.tsx";

type Modal = { kind: "add" } | { kind: "edit" | "offer" | "remove" | "email"; row: WaitlistRow } | null;

const prefText = (r: WaitlistRow) => {
  const types = r.roomTypes.map((t) => ROOM_TYPE_LABELS[t] ?? t).join(" or ");
  const wings = r.wings.join(" or ");
  return [types || "Any type", wings || "any wing"].join(", ");
};

export default function WaitlistPanel({ locationId, wings }: { locationId: Id<"locations">; wings: string[] }) {
  const data = useQuery(api.waitlist.list, { locationId });
  const move = useMutation(api.waitlist.move);
  const decline = useMutation(api.waitlist.declineOffer);
  const { confirm, ConfirmDialog } = useConfirm();
  const [modal, setModal] = useState<Modal>(null);

  const run = async (p: Promise<unknown>, ok?: string) => {
    try {
      await p;
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, "Something went wrong"));
    }
  };

  async function onDecline(row: WaitlistRow) {
    const yes = await confirm({ title: `Mark the offer to ${row.name} declined?`, description: `Apt ${row.offeredRoom ?? ""} goes back to vacant and they keep their place in line.`, confirmLabel: "Mark declined" });
    if (yes) await run(decline({ id: row._id }), "Offer declined");
  }

  if (data === undefined) return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  if (data === null) return <p className="text-sm text-muted-foreground">Pick a community to see its waitlist.</p>;
  const { rows, canEdit } = data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="rounded-xl border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Waiting</p>
          <p className="text-lg font-semibold tabular-nums">{rows.length}</p>
        </div>
        <div className="rounded-xl border bg-card px-3 py-2">
          <p className="text-xs text-muted-foreground">Deposits held</p>
          <p className="text-lg font-semibold tabular-nums">{money(data.depositsHeldCents)}</p>
        </div>
        {canEdit && <Button size="sm" className="ml-auto" onClick={() => setModal({ kind: "add" })}><Plus className="size-4" />Add to waitlist</Button>}
      </div>

      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ListOrdered /></EmptyMedia>
            <EmptyTitle>Nobody is waiting</EmptyTitle>
            <EmptyDescription>Add prospects who want an apartment that isn't open yet. You'll be alerted when one frees up.</EmptyDescription>
          </EmptyHeader>
          {canEdit && <EmptyContent><Button size="sm" onClick={() => setModal({ kind: "add" })}><Plus className="size-4" />Add to waitlist</Button></EmptyContent>}
        </Empty>
      ) : (
        <ol className="border rounded-xl bg-card divide-y overflow-hidden">
          {rows.map((r, i) => (
            <li key={r._id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className="size-8 shrink-0 rounded-full bg-primary/10 text-primary font-semibold text-sm grid place-items-center tabular-nums">{r.position}</span>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/leads/${r.leadId}`} className="font-medium hover:underline cursor-pointer">{r.name}</Link>
                    {r.stage && <Badge variant="secondary" className="capitalize text-[11px]">{r.stage}</Badge>}
                    {r.status === "offered" && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-[11px]">Offered Apt {r.offeredRoom}</Badge>}
                    {r.status === "offered" && r.offerEmailSentAt && <Badge variant="secondary" className="text-[11px]"><Mail className="size-3" /> Emailed</Badge>}
                    {r.status === "active" && r.upcomingRooms.slice(0, 2).map((u) => (
                      <Badge key={u._id} className={cn("text-[11px]", NOTICE_BADGE)}><CalendarClock className="size-3" /> Apt {u.roomNumber} opens {dateLabel(u.plannedMoveOut)}</Badge>
                    ))}
                    {r.status === "active" && r.matchingRooms.length > 0 && (
                      <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 text-[11px]">{r.matchingRooms.length} match{r.matchingRooms.length > 1 ? "es" : ""} open</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{prefText(r)} · on list since {dateLabel(r.addedOn)}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {r.desiredBy && <span className="flex items-center gap-1"><CalendarClock className="size-3" />Wants by {dateLabel(r.desiredBy)}</span>}
                    {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1 hover:text-foreground cursor-pointer"><Phone className="size-3" />{r.phone}</a>}
                    {r.email && <a href={`mailto:${r.email}`} className="flex items-center gap-1 hover:text-foreground cursor-pointer truncate"><Mail className="size-3" />{r.email}</a>}
                    {r.depositCents && (
                      <span className={r.depositPaidOn && !r.depositRefundedOn ? "text-foreground font-medium" : ""}>
                        Deposit {money(r.depositCents)} {r.depositRefundedOn ? "refunded" : r.depositPaidOn ? `paid ${dateLabel(r.depositPaidOn)}` : "not paid"}
                      </span>
                    )}
                  </div>
                  {r.notes && <p className="text-xs italic text-muted-foreground">{r.notes}</p>}
                </div>
              </div>
              {canEdit && (
                <div className="flex items-center gap-1 sm:shrink-0 pl-11 sm:pl-0">
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Move up" disabled={i === 0} onClick={() => run(move({ id: r._id, dir: "up" }))}><ArrowUp className="size-4" /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => run(move({ id: r._id, dir: "down" }))}><ArrowDown className="size-4" /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Edit" onClick={() => setModal({ kind: "edit", row: r })}><Pencil className="size-4" /></Button>
                  {r.status === "offered" ? (
                    <>
                      <Button size="sm" onClick={() => setModal({ kind: "email", row: r })} className="cursor-pointer">
                        <Mail className="size-3.5" /> {r.offerEmailSentAt ? "Email again" : "Email"}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => onDecline(r)}>Declined</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" disabled={r.matchingRooms.length === 0} title={r.matchingRooms.length === 0 ? "No matching vacancy right now" : undefined} onClick={() => setModal({ kind: "offer", row: r })}>Offer</Button>
                      <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label="Remove" onClick={() => setModal({ kind: "remove", row: r })}><X className="size-4" /></Button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {(modal?.kind === "add" || modal?.kind === "edit") && (
        <EntryDialog open locationId={locationId} wings={wings} entry={modal.kind === "edit" ? modal.row : null} onClose={() => setModal(null)} />
      )}
      {/* After an offer, go straight to the optional email so staff can let the family know */}
      {modal?.kind === "offer" && <OfferDialog entry={modal.row} onClose={() => setModal(null)} onOffered={() => setModal({ kind: "email", row: modal.row })} />}
      {modal?.kind === "email" && <OfferEmailDialog entryId={modal.row._id} name={modal.row.name} onClose={() => setModal(null)} />}
      {modal?.kind === "remove" && <RemoveDialog entry={modal.row} onClose={() => setModal(null)} />}
      {ConfirmDialog}
    </div>
  );
}
