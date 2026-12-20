import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { BriefcaseMedical, Plus, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { PARTNER_TYPE_LABELS, PARTNER_TYPES, type PartnerType } from "@/convex/carePartnersLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import PartnerCard from "./_components/partner-card.tsx";
import PartnerDialog, { type Partner } from "./_components/partner-dialog.tsx";
import ResidentsSheet from "./_components/residents-sheet.tsx";

type TypeFilter = PartnerType | "all";

/** Care partners: home health, hospice, physicians, pharmacies and therapy, and the residents each serves. */
export default function CarePartnersPage() {
  const { homeId, choose } = useHomeCommunity();
  const [picked, setPicked] = useState<Id<"locations"> | null>(null);
  const data = useQuery(api.carePartners.list, { locationId: picked ?? homeId });
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TypeFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<{ editing: Partner | null } | null>(null);
  const [openId, setOpenId] = useState<Id<"care_partners"> | null>(null);

  const visible = useMemo(() => (data?.partners ?? []).filter((p) => showArchived || p.isActive), [data, showArchived]);

  // Type chips show how many partners of each kind there are
  const typeCounts = useMemo(() => {
    const counts = new Map<PartnerType, number>();
    for (const p of visible) counts.set(p.type, (counts.get(p.type) ?? 0) + 1);
    return counts;
  }, [visible]);

  const partners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visible.filter(
      (p) => (type === "all" || p.type === type) && (!q || `${p.name} ${p.contactName ?? ""} ${p.phone ?? ""}`.toLowerCase().includes(q)),
    );
  }, [visible, search, type]);

  const opened = data?.partners.find((p) => p._id === openId) ?? null;
  const chips: { key: TypeFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: visible.length },
    ...PARTNER_TYPES.filter((t) => typeCounts.has(t)).map((t) => ({ key: t, label: PARTNER_TYPE_LABELS[t], count: typeCounts.get(t) ?? 0 })),
  ];

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><BriefcaseMedical className="w-6 h-6 text-primary" />Care Partners</h1>
            <p className="text-sm text-muted-foreground">Home health, hospice, physicians, pharmacies and therapy, and the residents each one serves.</p>
          </div>
          <div className="flex items-center gap-2">
            <CommunityPicker value={picked ?? homeId ?? null} onChange={(id) => { setPicked(id); choose(id); }} />
            {data?.canManage && (
              <Button size="sm" className="cursor-pointer" onClick={() => setDialog({ editing: null })}><Plus className="size-4" />Add partner</Button>
            )}
          </div>
        </div>

        {data === undefined ? (
          <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44 w-full" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">Pick a community to see its care partners. If one is picked, this section may be turned off there.</p>
        ) : data.partners.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><BriefcaseMedical /></EmptyMedia>
              <EmptyTitle>No care partners yet</EmptyTitle>
              <EmptyDescription>Add the home health and hospice agencies, physicians, pharmacies and therapists your residents use, so staff can reach them fast.</EmptyDescription>
            </EmptyHeader>
            {data.canManage && (
              <EmptyContent><Button size="sm" className="cursor-pointer" onClick={() => setDialog({ editing: null })}>Add partner</Button></EmptyContent>
            )}
          </Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-48">
                <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, contact or phone" className="pl-8" aria-label="Search care partners" />
              </div>
              <div className="flex items-center gap-2">
                <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} className="cursor-pointer" />
                <Label htmlFor="show-archived" className="text-sm cursor-pointer">Show archived</Label>
              </div>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by type">
              {chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={type === c.key}
                  onClick={() => setType(c.key)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm cursor-pointer transition-colors",
                    type === c.key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                  )}
                >
                  {c.label} <span className="tabular-nums opacity-80">{c.count}</span>
                </button>
              ))}
            </div>
            {partners.length === 0 ? (
              <p className="text-sm text-muted-foreground">No partners match.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {partners.map((p) => (
                  <PartnerCard key={p._id} partner={p} canManage={data.canManage} onEdit={() => setDialog({ editing: p })} onOpen={() => setOpenId(p._id)} />
                ))}
              </div>
            )}
          </>
        )}

        {data && (
          <>
            <PartnerDialog open={!!dialog} onClose={() => setDialog(null)} editing={dialog?.editing ?? null} locationId={data.locationId} isCorporate={data.isCorporate} />
            <ResidentsSheet partner={opened} locationId={data.locationId} onClose={() => setOpenId(null)} />
          </>
        )}
      </div>
    </div>
  );
}
