import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, ClipboardCheck, Package, PackageOpen, PackagePlus, Plus, ShoppingCart, Truck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { SupplyRow } from "@/convex/supplies.ts";
import { SUPPLY_CATEGORIES, type StockStatus, type SupplyCategory } from "@/convex/supplyLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { cn } from "@/lib/utils.ts";
import ItemDialog from "./_components/item-dialog.tsx";
import { errorText } from "./_lib/errors.ts";
import ReceiveDialog from "./_components/receive-dialog.tsx";
import CountSheet from "./_components/count-sheet.tsx";
import ReorderList from "./_components/reorder-list.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

const STATUS_BADGE: Record<StockStatus, { label: string; className: string }> = {
  out: { label: "Out", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
  low: { label: "Low", className: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" },
  ok: { label: "OK", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" },
};

type CategoryFilter = SupplyCategory | "all";

function StatTile({ icon: Icon, label, value, tone }: { icon: typeof Package; label: string; value: number; tone?: "danger" | "warning" }) {
  return (
    <Card className="py-4">
      <CardContent className="px-4 flex items-center gap-3">
        <div className={cn(
          "w-10 h-10 rounded-lg flex items-center justify-center bg-muted text-muted-foreground",
          tone === "danger" && value > 0 && "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
          tone === "warning" && value > 0 && "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
        )}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <p className="text-2xl font-bold tabular-nums leading-none">{value}</p>
          <p className="text-xs text-muted-foreground pt-1">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function StockRow({ item, canManage, onEdit, onReceive }: { item: SupplyRow; canManage: boolean; onEdit: () => void; onReceive: () => void }) {
  const badge = STATUS_BADGE[item.status];
  const pct = item.parLevel > 0 ? Math.min(100, Math.round((item.onHand / item.parLevel) * 100)) : 100;
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <button type="button" onClick={canManage ? onEdit : undefined} className={cn("flex-1 min-w-0 text-left", canManage ? "cursor-pointer" : "cursor-default")}>
        <div className="flex items-center gap-2">
          <p className="font-medium truncate">{item.name}</p>
          <Badge className={cn("text-xs shrink-0", badge.className)}>{badge.label}</Badge>
        </div>
        <div className="flex items-center gap-2 pt-1.5">
          <div className="h-1.5 w-24 sm:w-40 rounded-full bg-muted overflow-hidden">
            <div
              className={cn("h-full rounded-full", item.status === "ok" ? "bg-emerald-500" : item.status === "low" ? "bg-amber-500" : "bg-red-500")}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-xs text-muted-foreground truncate">
            {item.lastCountedAt ? `Counted ${formatDistanceToNow(new Date(item.lastCountedAt), { addSuffix: true })}` : "Never counted"}
            {item.vendorName ? ` · ${item.vendorName}` : ""}
          </span>
        </div>
      </button>
      <div className="text-right shrink-0">
        <p className="text-lg font-semibold tabular-nums leading-none">{item.onHand}</p>
        <p className="text-xs text-muted-foreground">of {item.parLevel} {item.unit}</p>
      </div>
      <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0 cursor-pointer" aria-label={`Receive ${item.name}`} onClick={onReceive}>
        <Truck className="w-4 h-4" />
      </Button>
    </div>
  );
}

function SuppliesInner() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const isCorporate = currentUser?.role === "corporate";
  const requested = isCorporate ? picked ?? currentUser?.locationId ?? locations?.[0]?._id : undefined;
  const data = useQuery(api.supplies.list, currentUser ? { locationId: requested } : "skip");
  const addStarter = useMutation(api.supplies.addStarterItems);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [onlyLow, setOnlyLow] = useState(false);
  const [editing, setEditing] = useState<SupplyRow | "new" | null>(null);
  const [receiving, setReceiving] = useState<SupplyRow | null>(null);
  const [seeding, setSeeding] = useState(false);

  const items = useMemo(() => data?.items ?? [], [data]);
  const stats = useMemo(() => ({
    total: items.length,
    out: items.filter((i) => i.status === "out").length,
    low: items.filter((i) => i.status === "low").length,
    toOrder: items.filter((i) => i.suggested > 0).length,
  }), [items]);
  const shown = items.filter((i) => (category === "all" || i.category === category) && (!onlyLow || i.status !== "ok"));
  const grouped = (Object.keys(SUPPLY_CATEGORIES) as SupplyCategory[])
    .map((c) => [c, shown.filter((i) => i.category === c)] as const)
    .filter(([, rows]) => rows.length > 0);

  if (data === undefined || currentUser === undefined) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
      </div>
    );
  }
  if (!data.canCount) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Package /></EmptyMedia>
          <EmptyTitle>Supplies aren't part of your role</EmptyTitle>
          <EmptyDescription>Ask an administrator if you need to count or order supplies.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (!data.locationId) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Package /></EmptyMedia>
          <EmptyTitle>No community assigned</EmptyTitle>
          <EmptyDescription>Supplies are tracked per community. Ask an administrator to assign you to one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const locationId = data.locationId;
  const locationName = locations?.find((l) => l._id === locationId)?.name ?? "Community";

  const seed = async () => {
    setSeeding(true);
    try {
      const { added } = await addStarter({ locationId });
      toast.success(`Added ${added} common supplies. Do a count to fill in what's on hand.`);
    } catch (err) {
      toast.error(errorText(err, "Couldn't add starter items"));
    } finally {
      setSeeding(false);
    }
  };

  const categoryPicker = (
    <Select value={category} onValueChange={(v) => setCategory(v as CategoryFilter)}>
      <SelectTrigger className="h-10 w-full sm:w-44 cursor-pointer" aria-label="Category"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All categories</SelectItem>
        {(Object.keys(SUPPLY_CATEGORIES) as SupplyCategory[]).map((c) => <SelectItem key={c} value={c}>{SUPPLY_CATEGORIES[c]}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Package className="w-6 h-6 text-primary" />Supplies</h1>
          <p className="text-sm text-muted-foreground">Count what's on the shelf, see what's low, and send a reorder list.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          {isCorporate && locations && (
            <Select value={locationId} onValueChange={(v) => setPicked(v as Id<"locations">)}>
              <SelectTrigger className="h-10 flex-1 sm:w-40 cursor-pointer" aria-label="Community"><SelectValue /></SelectTrigger>
              <SelectContent>{locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
          {data.canManage && items.length > 0 && (
            <Button onClick={() => setEditing("new")} className="h-10 cursor-pointer"><Plus className="w-4 h-4" />Add item</Button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
            <EmptyTitle>No supplies tracked at {locationName} yet</EmptyTitle>
            <EmptyDescription>
              {data.canManage ? "Start with a list of common senior living supplies, or add your own items." : "An administrator needs to set up the supply list first."}
            </EmptyDescription>
          </EmptyHeader>
          {data.canManage && (
            <EmptyContent className="flex-row flex-wrap justify-center gap-2">
              <Button onClick={seed} disabled={seeding} className="cursor-pointer">{seeding ? <Spinner /> : <PackagePlus className="w-4 h-4" />}Add common supplies</Button>
              <Button variant="secondary" onClick={() => setEditing("new")} className="cursor-pointer"><Plus className="w-4 h-4" />Add one item</Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile icon={Package} label="Items tracked" value={stats.total} />
            <StatTile icon={AlertTriangle} label="Out of stock" value={stats.out} tone="danger" />
            <StatTile icon={PackageOpen} label="Below par" value={stats.low} tone="warning" />
            <StatTile icon={ShoppingCart} label="To reorder" value={stats.toOrder} tone="warning" />
          </div>

          <Tabs defaultValue="stock">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="stock" className="cursor-pointer"><Package className="w-4 h-4" />Stock</TabsTrigger>
              <TabsTrigger value="count" className="cursor-pointer"><ClipboardCheck className="w-4 h-4" />Count</TabsTrigger>
              <TabsTrigger value="reorder" className="cursor-pointer">
                <ShoppingCart className="w-4 h-4" />Reorder{stats.toOrder > 0 && <Badge className="ml-1 h-5 px-1.5 text-xs">{stats.toOrder}</Badge>}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="stock" className="space-y-3 pt-3">
              <div className="flex flex-wrap gap-2">
                {categoryPicker}
                <Button variant={onlyLow ? "default" : "secondary"} onClick={() => setOnlyLow((v) => !v)} className="h-10 cursor-pointer">
                  <AlertTriangle className="w-4 h-4" />Low and out only
                </Button>
              </div>
              {grouped.length === 0 ? (
                <Empty className="border rounded-xl">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Package /></EmptyMedia>
                    <EmptyTitle>Everything's stocked</EmptyTitle>
                    <EmptyDescription>No items in this view are below par.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : grouped.map(([cat, rows]) => (
                <div key={cat} className="space-y-1.5">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground px-1">{SUPPLY_CATEGORIES[cat]}</h2>
                  <div className="divide-y rounded-xl border bg-card">
                    {rows.map((item) => (
                      <StockRow key={item._id} item={item} canManage={data.canManage} onEdit={() => setEditing(item)} onReceive={() => setReceiving(item)} />
                    ))}
                  </div>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="count" className="space-y-3 pt-3">
              <div className="flex gap-2">{categoryPicker}</div>
              <CountSheet items={items} category={category} />
            </TabsContent>

            <TabsContent value="reorder" className="pt-3">
              <ReorderList items={items} locationName={locationName} preparedBy={currentUser?.name ?? "Staff"} />
            </TabsContent>
          </Tabs>
        </>
      )}

      {editing && (
        <ItemDialog item={editing === "new" ? undefined : editing} locationId={locationId} onClose={() => setEditing(null)} />
      )}
      {receiving && <ReceiveDialog item={receiving} onClose={() => setReceiving(null)} />}
    </div>
  );
}

export default function SuppliesPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <AuthLoading><Skeleton className="h-64 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="py-16 text-center space-y-3"><p className="text-muted-foreground">Sign in to manage supplies.</p><SignInButton /></div>
      </Unauthenticated>
      <Authenticated><SuppliesInner /></Authenticated>
    </div>
  );
}
