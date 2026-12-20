import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Plus, Printer, Search, Tag } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { ASSET_CATEGORIES, CATEGORY_LABELS, STATUS_LABELS, warrantyState } from "@/convex/assetLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import AssetDialog from "./_components/asset-dialog.tsx";
import LabelsDialog, { type LabelAsset } from "./_components/labels-dialog.tsx";
import { STATUS_TONE } from "./_lib/status.ts";

function AssetsInner() {
  const navigate = useNavigate();
  const { homeId, choose } = useHomeCommunity();
  const data = useQuery(api.assets.list, { locationId: homeId ?? undefined });
  const locations = useQuery(api.locations.list, {});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("active");
  const [adding, setAdding] = useState(false);
  const [labels, setLabels] = useState<LabelAsset[] | null>(null);
  const today = todayLocal();

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.assets ?? []).filter((a) =>
      (category === "all" || a.category === category)
      && (status === "all" || (status === "active" ? a.status !== "retired" : a.status === status))
      && (!q || `${a.tag} ${a.name} ${a.area ?? ""} ${a.model ?? ""}`.toLowerCase().includes(q)));
  }, [data, search, category, status]);

  if (data === undefined) return <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>;
  if (data === null) return null;
  if (!data.canView) return <p className="text-sm text-muted-foreground">You don't have access to the asset register.</p>;
  const community = locations?.find((l) => l._id === data.locationId)?.name ?? "";
  const repairs = data.assets.filter((a) => a.status === "needs_repair" || a.status === "out_of_service").length;
  const warranties = data.assets.filter((a) => a.status !== "retired" && warrantyState(a.warrantyEnds ?? undefined, today) === "expiring").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="basis-full sm:basis-0 flex-1 min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2"><Tag className="w-6 h-6 text-primary" />Asset Tags</h1>
          <p className="text-sm text-muted-foreground mt-1">Every piece of equipment with a QR tag. Scan a tag with a phone to see its repairs, warranty and service.</p>
        </div>
        <CommunityPicker value={data.locationId} onChange={choose} />
        {shown.length > 0 && (
          <Button variant="secondary" onClick={() => setLabels(shown)} className="cursor-pointer"><Printer className="w-4 h-4" />Print tags</Button>
        )}
        {data.canManage && data.locationId && <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Tag equipment</Button>}
      </div>

      {data.assets.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Tagged", value: data.assets.filter((a) => a.status !== "retired").length, tone: "" },
            { label: "Need repair", value: repairs, tone: repairs ? "text-amber-700 dark:text-amber-400" : "" },
            { label: "Warranty ending soon", value: warranties, tone: warranties ? "text-amber-700 dark:text-amber-400" : "" },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border bg-card p-3">
              <p className={cn("text-2xl font-semibold", s.tone)}>{s.value}</p>
              <p className="text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tag, name, area or model" className="pl-8" />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-40 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {ASSET_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Not retired</SelectItem>
            <SelectItem value="all">All statuses</SelectItem>
            {Object.entries(STATUS_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {!data.locationId ? (
        <p className="text-sm text-muted-foreground">Pick a community to see its equipment.</p>
      ) : data.assets.length === 0 ? (
        <Empty className="border rounded-2xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Tag /></EmptyMedia>
            <EmptyTitle>No equipment tagged yet</EmptyTitle>
            <EmptyDescription>Start with what fails most: HVAC units, kitchen equipment, washers, dryers and the generator.</EmptyDescription>
          </EmptyHeader>
          {data.canManage && <EmptyContent><Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer">Tag equipment</Button></EmptyContent>}
        </Empty>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Nothing matches those filters.</p>
      ) : (
        <div className="rounded-2xl border divide-y overflow-hidden">
          {shown.map((a) => {
            const w = warrantyState(a.warrantyEnds ?? undefined, today);
            return (
              <button key={a._id} onClick={() => navigate(`/assets/${a._id}`)} className="w-full flex items-center gap-3 p-3 text-left hover:bg-muted/50 cursor-pointer">
                <span className="font-mono text-xs font-semibold rounded-md bg-primary/10 text-primary px-1.5 py-1 shrink-0">{a.tag}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{a.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{CATEGORY_LABELS[a.category]}{a.area && ` · ${a.area}`}{a.model && ` · ${a.model}`}</p>
                </div>
                {w === "expiring" && <Badge variant="outline" className="hidden sm:inline-flex">Warranty ending</Badge>}
                <span className={cn("text-xs font-medium rounded-full px-2 py-0.5 shrink-0", STATUS_TONE[a.status])}>{STATUS_LABELS[a.status]}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            );
          })}
        </div>
      )}
      {adding && data.locationId && (
        <AssetDialog locationId={data.locationId} onClose={() => setAdding(false)} onCreated={(id) => navigate(`/assets/${id}`)} />
      )}
      {labels && <LabelsDialog assets={labels} community={community} onClose={() => setLabels(null)} />}
    </div>
  );
}

export default function AssetsPage() {
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      <AuthLoading><Skeleton className="h-64 w-full" /></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to see the asset register.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><AssetsInner /></Authenticated>
    </div>
  );
}
