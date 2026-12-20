import { useState } from "react";
import { useQuery } from "convex/react";
import { ArrowDownLeft, ArrowUpRight, Ban, Paperclip, PiggyBank } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { money, type TrustKind } from "@/convex/trustLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import TransactionDialog from "./transaction-dialog.tsx";
import StatementButton from "./statement-button.tsx";
import { CosignButton, VoidDialog } from "./txn-actions.tsx";

type Voiding = { id: Id<"trust_transactions">; amountCents: number };

/** One resident's personal funds ledger. */
export default function TrustLedger({ leadId, residentName }: { leadId: Id<"leads">; residentName: string }) {
  const data = useQuery(api.trust.forResident, { leadId });
  const [adding, setAdding] = useState<TrustKind | null>(null);
  const [voiding, setVoiding] = useState<Voiding | null>(null);

  if (data === undefined) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  if (data === null) return <p className="text-sm text-muted-foreground">You don't have access to this resident's funds.</p>;
  const { account, rows } = data;
  const pendingCents = (account?.balanceCents ?? 0) - data.available;

  const actions = data.canManage && (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => setAdding("deposit")} className="cursor-pointer"><ArrowDownLeft className="w-4 h-4" />Deposit</Button>
      {account && <Button size="sm" variant="secondary" onClick={() => setAdding("withdrawal")} disabled={data.available <= 0} className="cursor-pointer"><ArrowUpRight className="w-4 h-4" />Withdrawal</Button>}
    </div>
  );

  return (
    <div className="space-y-4">
      {!account ? (
        <Empty className="border rounded-xl bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon"><PiggyBank /></EmptyMedia>
            <EmptyTitle>No personal funds on file</EmptyTitle>
            <EmptyDescription>Record a first deposit when the resident or family leaves spending money with the community.</EmptyDescription>
          </EmptyHeader>
          {actions && <EmptyContent>{actions}</EmptyContent>}
        </Empty>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Balance</p>
              <p className="text-xl font-semibold tabular-nums">{money(account.balanceCents)}</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Waiting for co-sign</p>
              <p className={cn("text-xl font-semibold tabular-nums", pendingCents > 0 && "text-amber-700 dark:text-amber-400")}>{money(pendingCents)}</p>
            </div>
            <div className="rounded-xl border bg-card p-3 col-span-2 sm:col-span-1">
              <p className="text-xs text-muted-foreground">Last activity</p>
              <p className="text-sm font-medium pt-1">{dateLabel(account.lastActivityOn ?? account.openedOn)}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {actions || <span />}
            <StatementButton leadId={leadId} />
          </div>
          <div className="border rounded-xl bg-card divide-y overflow-hidden">
            {rows.map((t) => {
              const voided = t.status === "voided";
              const deposit = t.kind === "deposit";
              return (
                <div key={t._id} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", voided && "opacity-60")}>
                  <div className={cn("w-8 h-8 shrink-0 rounded-full flex items-center justify-center", deposit ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-muted text-foreground")}>
                    {deposit ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-40">
                    <p className={cn("text-sm font-medium break-words", voided && "line-through")}>{t.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {dateLabel(t.date)} · {t.method} · {t.recordedByName}
                      {t.witnessName ? ` · co-signed by ${t.witnessName}` : ""}
                    </p>
                    {voided && <p className="text-xs italic text-muted-foreground">Voided by {t.voidedByName}: {t.voidReason}</p>}
                  </div>
                  {t.receiptUrl && (
                    <a href={t.receiptUrl} target="_blank" rel="noreferrer" className="text-xs text-primary inline-flex items-center gap-1 cursor-pointer hover:underline">
                      <Paperclip className="w-3.5 h-3.5" />Receipt
                    </a>
                  )}
                  {t.status === "pending" && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">Needs co-sign</Badge>}
                  {t.status === "pending" && data.canManage && <CosignButton txnId={t._id} recordedBy={t.recordedBy} myId={data.myId} />}
                  <div className="text-right w-24">
                    <p className={cn("text-sm font-semibold tabular-nums", deposit && "text-emerald-700 dark:text-emerald-400", voided && "line-through")}>
                      {deposit ? "+" : "-"}{money(t.amountCents)}
                    </p>
                    {t.status === "posted" && <p className="text-xs text-muted-foreground tabular-nums">{money(t.balanceAfter)}</p>}
                  </div>
                  {data.canVoid && !voided && (
                    <Button size="icon" variant="ghost" aria-label="Void entry" onClick={() => setVoiding({ id: t._id, amountCents: t.amountCents })} className="cursor-pointer h-8 w-8">
                      <Ban className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {adding && <TransactionDialog leadId={leadId} residentName={residentName} kind={adding} availableCents={data.available} onClose={() => setAdding(null)} />}
      {voiding && <VoidDialog txnId={voiding.id} amountCents={voiding.amountCents} onClose={() => setVoiding(null)} />}
    </div>
  );
}
