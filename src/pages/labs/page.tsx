import { useMemo, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { CheckCircle2, FlaskConical, Plus, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { addDays, labState } from "@/convex/labsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import LabItem from "@/components/labs/lab-item.tsx";
import OrderLabDialog from "@/components/labs/order-lab-dialog.tsx";
import type { Lab } from "@/components/labs/lab-lib.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";

const matches = (l: Lab, q: string) => !q || `${l.testName} ${l.residentName ?? ""} ${l.unit ?? ""}`.toLowerCase().includes(q);

/** Every lab waiting on a result or a nurse's review at one community, plus finished results. */
export default function LabsPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const locationId = picked ?? homeId ?? undefined;
  const data = useQuery(api.labs.board, { locationId });
  const [tab, setTab] = useState("review");
  const [search, setSearch] = useState("");
  const [ordering, setOrdering] = useState(false);
  const today = localToday();
  const q = search.trim().toLowerCase();

  const pending = useMemo(() => (data?.pending ?? []).filter((l) => matches(l, q)), [data, q]);
  const review = useMemo(() => (data?.review ?? []).filter((l) => matches(l, q)), [data, q]);

  const stats = useMemo(() => {
    const p = data?.pending ?? [];
    return [
      { label: "Needs review", value: data?.review.length ?? 0, alert: true },
      { label: "Critical", value: (data?.review ?? []).filter((l) => l.critical).length, alert: true },
      { label: "Overdue", value: p.filter((l) => labState(l, today) === "overdue").length, alert: true },
      { label: "Due in 3 days", value: p.filter((l) => l.dueOn >= today && l.dueOn <= addDays(today, 3)).length },
    ];
  }, [data, today]);

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><FlaskConical className="w-6 h-6 text-primary" />Lab Results</h1>
            <p className="text-sm text-muted-foreground">Labs waiting on results, abnormal results waiting on a nurse, and everything already done.</p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={locationId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            {data?.canEdit && <Button size="sm" onClick={() => setOrdering(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Order lab</Button>}
          </div>
        </div>

        {data === undefined ? (
          <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see its labs. If Lab Results is turned off for this community, an admin can turn it on in Settings.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {stats.map((s) => (
                <Card key={s.label} className="py-4">
                  <CardContent className="px-4">
                    <p className={cn("text-2xl font-semibold tabular-nums", s.alert && s.value > 0 && "text-destructive")}>{s.value}</p>
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Tabs value={tab} onValueChange={setTab}>
              <div className="flex flex-wrap items-center gap-2">
                <TabsList>
                  <TabsTrigger value="review" className="cursor-pointer">Review ({data.review.length})</TabsTrigger>
                  <TabsTrigger value="pending" className="cursor-pointer">Waiting ({data.pending.length})</TabsTrigger>
                  <TabsTrigger value="done" className="cursor-pointer">History</TabsTrigger>
                </TabsList>
                {tab !== "done" && (
                  <div className="relative ml-auto w-full sm:w-56">
                    <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Resident, unit or test" className="pl-8 h-9" />
                  </div>
                )}
              </div>

              <TabsContent value="review" className="pt-3">
                <LabList labs={review} today={today} canEdit={data.canEdit} canReview={data.canReview}
                  empty={{ title: "Nothing to review", description: "Abnormal results show up here until a nurse signs them off." }} />
              </TabsContent>
              <TabsContent value="pending" className="pt-3">
                <LabList labs={pending} today={today} canEdit={data.canEdit} canReview={data.canReview}
                  empty={{ title: "No labs waiting", description: "Ordered labs show up here, soonest due first, until results are entered." }} />
              </TabsContent>
              <TabsContent value="done" className="pt-3">
                <History locationId={data.locationId} today={today} canEdit={data.canEdit} canReview={data.canReview} />
              </TabsContent>
            </Tabs>
            {data.truncated && <p className="text-xs text-muted-foreground">Showing the first 300 in each list.</p>}
          </>
        )}
      </div>
      {ordering && <OrderLabDialog locationId={locationId} onClose={() => setOrdering(false)} />}
    </div>
  );
}

type ListProps = { labs: Lab[]; today: string; canEdit: boolean; canReview: boolean; empty: { title: string; description: string } };

function LabList({ labs, today, canEdit, canReview, empty }: ListProps) {
  if (labs.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><CheckCircle2 /></EmptyMedia>
          <EmptyTitle>{empty.title}</EmptyTitle>
          <EmptyDescription>{empty.description}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return <div className="space-y-2">{labs.map((l) => <LabItem key={l._id} lab={l} today={today} canEdit={canEdit} canReview={canReview} showResident />)}</div>;
}

function History({ locationId, today, canEdit, canReview }: { locationId: Id<"locations">; today: string; canEdit: boolean; canReview: boolean }) {
  const { results, status, loadMore } = usePaginatedQuery(api.labs.recent, { locationId }, { initialNumItems: 20 });
  if (status === "LoadingFirstPage") return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  return (
    <div className="space-y-2">
      {results.length === 0 && status === "Exhausted" ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FlaskConical /></EmptyMedia>
            <EmptyTitle>No finished labs yet</EmptyTitle>
            <EmptyDescription>Normal results, reviewed results and cancelled labs are kept here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        results.map((l) => <LabItem key={l._id} lab={l} today={today} canEdit={canEdit} canReview={canReview} showResident />)
      )}
      {status === "CanLoadMore" && <Button size="sm" variant="secondary" onClick={() => loadMore(20)} className="cursor-pointer">Load more</Button>}
      {status === "LoadingMore" && <Skeleton className="h-20 w-full" />}
    </div>
  );
}
