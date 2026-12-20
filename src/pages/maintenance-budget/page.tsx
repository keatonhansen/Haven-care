import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, PiggyBank, Plus, Settings2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { BUDGET_CATEGORIES, shiftMonth } from "@/convex/maintBudgetLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import BudgetBar from "./_components/budget-bar.tsx";
import BudgetDialog from "./_components/budget-dialog.tsx";
import ExpenseDialog from "./_components/expense-dialog.tsx";
import ExpenseLog from "./_components/expense-log.tsx";
import { monthLabel, thisMonth } from "./_lib/budget.ts";

function BudgetInner() {
  const { homeId, choose } = useHomeCommunity();
  const [month, setMonth] = useState(thisMonth);
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const data = useQuery(api.maintBudget.overview, { locationId: homeId, month });
  const isCurrent = month >= thisMonth();

  const totalBudget = data ? Object.values(data.monthly).reduce((s, c) => s + c, 0) : 0;
  // Show budgeted categories, plus any with spending this month.
  const rows = data ? BUDGET_CATEGORIES.filter((c) => (data.monthly[c.key] ?? 0) > 0 || (data.spent[c.key] ?? 0) > 0) : [];

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><PiggyBank className="w-6 h-6 text-primary" />Maintenance Budget</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl text-pretty">
            Your monthly budget for each spending category and a log of every purchase against it.
          </p>
        </div>
        <CommunityPicker value={data?.locationId ?? homeId ?? null} onChange={choose} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))} className="cursor-pointer"><ChevronLeft className="w-4 h-4" /></Button>
          <p className="text-base font-semibold w-36 text-center">{monthLabel(month)}</p>
          <Button size="icon" variant="ghost" aria-label="Next month" disabled={isCurrent} onClick={() => setMonth((m) => shiftMonth(m, 1))} className="cursor-pointer"><ChevronRight className="w-4 h-4" /></Button>
        </div>
        <div className="flex-1" />
        {data?.canEdit && (
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)} className="cursor-pointer"><Settings2 className="w-4 h-4" />Set budget</Button>
        )}
        {data?.locationId && (
          <Button size="sm" onClick={() => setLogging(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Log expense</Button>
        )}
      </div>

      {data === undefined ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
        </div>
      ) : data === null || !data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its maintenance budget.</p>
      ) : (
        <>
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <BudgetBar label="Total this month" spentCents={data.totalSpent} budgetCents={totalBudget} large />
            {totalBudget === 0 && (
              <p className="mt-3 text-sm text-muted-foreground text-pretty">
                {data.canEdit ? "No budget set yet. Set a monthly amount for each category to track spenddown." : "No budget set yet. Maintenance staff can set one."}
              </p>
            )}
            {data.updatedByName && <p className="mt-2 text-[11px] text-muted-foreground">Budget last set by {data.updatedByName}</p>}
          </section>

          {rows.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">By category</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map((c) => (
                  <div key={c.key} className="rounded-xl border bg-card p-3 sm:p-4">
                    <BudgetBar label={c.label} spentCents={data.spent[c.key] ?? 0} budgetCents={data.monthly[c.key] ?? 0} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Expenses in {monthLabel(month)}</h2>
            <ExpenseLog expenses={data.expenses} onLog={() => setLogging(true)} />
          </section>

          {editing && <BudgetDialog locationId={data.locationId} monthly={data.monthly} onClose={() => setEditing(false)} />}
          {logging && <ExpenseDialog locationId={data.locationId} onClose={() => setLogging(false)} />}
        </>
      )}
    </div>
  );
}

export default function MaintenanceBudgetPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view the maintenance budget.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><BudgetInner /></Authenticated>
    </>
  );
}
