import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Handshake, Plus, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import AgencyCard from "./_components/agency-card.tsx";
import AgencyDialog, { type Agency } from "./_components/agency-dialog.tsx";
import ReferralsSheet from "./_components/referrals-sheet.tsx";

/** Placement agencies: who they are, what they charge, and the move-ins they send. */
export default function PlacementAgenciesPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const data = useQuery(api.placementAgencies.list, { locationId: picked ?? homeId });
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<{ editing: Agency | null } | null>(null);
  const [openId, setOpenId] = useState<Id<"placement_agencies"> | null>(null);

  const agencies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.agencies ?? []).filter(
      (a) => (showArchived || a.isActive) && (!q || `${a.name} ${a.contactName ?? ""}`.toLowerCase().includes(q)),
    );
  }, [data, search, showArchived]);

  const totals = useMemo(() => {
    const all = data?.agencies ?? [];
    const sum = (k: "referrals" | "moveIns" | "feesOwed") => all.reduce((n, a) => n + a.stats[k], 0);
    const referrals = sum("referrals");
    const moveIns = sum("moveIns");
    return [
      { label: "Active agencies", value: all.filter((a) => a.isActive).length },
      { label: "Referrals", value: referrals },
      { label: "Move-ins from agencies", value: moveIns },
      { label: "Fees not marked paid", value: sum("feesOwed"), alert: true },
    ];
  }, [data]);

  const opened = data?.agencies.find((a) => a._id === openId) ?? null;

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Handshake className="w-6 h-6 text-primary" />Placement Agencies</h1>
            <p className="text-sm text-muted-foreground">Referral agencies, what they charge, and the move-ins they bring in.</p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={picked ?? homeId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            {data?.canManage && (
              <Button size="sm" className="cursor-pointer" onClick={() => setDialog({ editing: null })}><Plus className="size-4" />Add agency</Button>
            )}
          </div>
        </div>

        {data === undefined ? (
          <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-60 w-full" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see its placement agencies. If one is picked, you may not have access to this page there.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {totals.map((t) => (
                <Card key={t.label} className="py-4">
                  <CardContent className="px-4">
                    <p className={t.alert && t.value > 0 ? "text-2xl font-semibold tabular-nums text-amber-700" : "text-2xl font-semibold tabular-nums"}>{t.value}</p>
                    <p className="text-xs text-muted-foreground">{t.label}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            {data.agencies.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Handshake /></EmptyMedia>
                  <EmptyTitle>No placement agencies yet</EmptyTitle>
                  <EmptyDescription>Add the agencies that refer families to you, with their fee terms, to see which ones bring move-ins.</EmptyDescription>
                </EmptyHeader>
                {data.canManage && (
                  <EmptyContent><Button size="sm" className="cursor-pointer" onClick={() => setDialog({ editing: null })}>Add agency</Button></EmptyContent>
                )}
              </Empty>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-48">
                    <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agencies or contacts" className="pl-8" aria-label="Search agencies" />
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} className="cursor-pointer" />
                    <Label htmlFor="show-archived" className="text-sm cursor-pointer">Show archived</Label>
                  </div>
                </div>
                {agencies.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No agencies match.</p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {agencies.map((a) => (
                      <AgencyCard key={a._id} agency={a} canManage={data.canManage} onEdit={() => setDialog({ editing: a })} onOpen={() => setOpenId(a._id)} />
                    ))}
                  </div>
                )}
              </>
            )}

            <AgencyDialog
              open={!!dialog}
              onClose={() => setDialog(null)}
              editing={dialog?.editing ?? null}
              locationId={data.locationId}
              isCorporate={data.isCorporate}
            />
            <ReferralsSheet agency={opened} locationId={data.locationId} canEdit={data.canEdit} onClose={() => setOpenId(null)} />
          </>
        )}
      </div>
    </div>
  );
}
