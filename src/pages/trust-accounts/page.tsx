import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { PiggyBank, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { money } from "@/convex/trustLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { CosignButton } from "@/components/trust/txn-actions.tsx";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

function TrustInner() {
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const data = useQuery(api.trust.overview, { locationId: picked ?? undefined });

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><PiggyBank className="w-6 h-6 text-primary" />Resident Trust Accounts</h1>
          <p className="text-sm text-muted-foreground mt-1">Personal funds held for residents. Open a resident to record deposits, withdrawals and print statements.</p>
        </div>
        <CommunityPicker value={picked ?? data?.locationId ?? null} onChange={setPicked} />
      </div>

      {data === undefined ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : data === null ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its accounts.</p>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Total held</p>
              <p className="text-xl font-semibold tabular-nums">{money(data.totalCents)}</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="text-xs text-muted-foreground">Accounts</p>
              <p className="text-xl font-semibold tabular-nums">{data.accounts.length}</p>
            </div>
            <div className="rounded-xl border bg-card p-3 col-span-2 sm:col-span-1">
              <p className="text-xs text-muted-foreground">Waiting for co-sign</p>
              <p className="text-xl font-semibold tabular-nums">{data.pending.length}</p>
            </div>
          </div>

          {data.pending.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold">Cash withdrawals waiting for a second signature</h2>
              <div className="border rounded-xl bg-card divide-y overflow-hidden border-amber-300 dark:border-amber-800">
                {data.pending.map((p) => (
                  <div key={p._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                    <div className="flex-1 min-w-40">
                      <Link to={`/leads/${p.leadId}?tab=trust`} className="text-sm font-medium hover:underline cursor-pointer">{p.name}</Link>
                      <p className="text-xs text-muted-foreground">{dateLabel(p.date)} · {p.description} · by {p.recordedByName}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{money(p.amountCents)}</span>
                    {data.canManage && <CosignButton txnId={p._id} recordedBy={p.recordedBy} myId={data.myId} />}
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.accounts.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><Users /></EmptyMedia>
                <EmptyTitle>No trust accounts yet</EmptyTitle>
                <EmptyDescription>Open a resident's record and use the Personal Funds tab to record a first deposit.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="border rounded-xl bg-card divide-y overflow-hidden">
              {data.accounts.map((a) => (
                <Link key={a._id} to={`/leads/${a.leadId}?tab=trust`} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-muted/50 cursor-pointer">
                  <div className="flex-1 min-w-40">
                    <p className="text-sm font-medium">{a.room ? `${a.room} · ` : ""}{a.name}</p>
                    <p className="text-xs text-muted-foreground">Last activity {dateLabel(a.lastActivityOn ?? a.openedOn)}</p>
                  </div>
                  {a.stage === "moved_out" && a.balanceCents > 0 && <Badge variant="destructive">Moved out, refund due</Badge>}
                  {a.pendingCount > 0 && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">{a.pendingCount} pending</Badge>}
                  <span className="text-sm font-semibold tabular-nums w-24 text-right">{money(a.balanceCents)}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function TrustAccountsPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view trust accounts.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><TrustInner /></Authenticated>
    </>
  );
}
