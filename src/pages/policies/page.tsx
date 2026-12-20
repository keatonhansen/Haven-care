import { useMemo, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { BookOpen, CheckCircle2, Globe, Paperclip, Plus, Search } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { POLICY_KINDS, labelOfKind } from "./_lib/kinds.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { dayLabel } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import PolicyDialog from "./_components/policy-dialog.tsx";

function PoliciesInner() {
  const { homeId, choose } = useHomeCommunity();
  const [archived, setArchived] = useState(false);
  const data = useQuery(api.policies.list, { locationId: homeId ?? undefined, archived });
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [adding, setAdding] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.policies ?? []).filter((p) =>
      (kind === "all" || p.kind === kind) && (!onlyMine || p.needsMyAck) &&
      (!q || `${p.title} ${p.number ?? ""} ${p.category}`.toLowerCase().includes(q)));
  }, [data, search, kind, onlyMine]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof shown>();
    for (const p of shown) m.set(p.category, [...(m.get(p.category) ?? []), p]);
    return [...m.entries()];
  }, [shown]);

  if (data === undefined) return <div className="p-6 max-w-5xl mx-auto space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>;
  if (data === null) return <div className="p-6 max-w-5xl mx-auto text-muted-foreground">Policies aren't available for your account.</div>;

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><BookOpen className="w-6 h-6 text-primary" />Handbook & Policies</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {data.pendingForMe > 0 ? `${data.pendingForMe} waiting for you to read and acknowledge.` : "You're caught up on everything assigned to you."}
          </p>
        </div>
        <CommunityPicker value={data.locationId} onChange={choose} />
        {data.canManage && <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />New policy</Button>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-52">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search policies" className="pl-9" />
        </div>
        <div className="flex gap-1">
          {[{ key: "all", label: "All" }, ...POLICY_KINDS].map((k) => (
            <button key={k.key} onClick={() => setKind(k.key)}
              className={cn("rounded-full px-3 py-1.5 text-xs border cursor-pointer", kind === k.key ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}>
              {k.key === "all" ? "All" : k.key === "handbook" ? "Handbook" : k.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer"><Switch checked={onlyMine} onCheckedChange={setOnlyMine} />Needs me</label>
        {data.canManage && <label className="flex items-center gap-2 text-sm cursor-pointer"><Switch checked={archived} onCheckedChange={setArchived} />Retired</label>}
      </div>

      {shown.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><BookOpen /></EmptyMedia>
            <EmptyTitle>{data.policies.length === 0 ? "No policies yet" : "Nothing matches"}</EmptyTitle>
            <EmptyDescription>{data.policies.length === 0 ? "Start with your employee handbook, then add each policy and procedure." : "Try another search or filter."}</EmptyDescription>
          </EmptyHeader>
          {data.canManage && data.policies.length === 0 && <EmptyContent><Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer">Add the handbook</Button></EmptyContent>}
        </Empty>
      ) : groups.map(([category, rows]) => (
        <section key={category} className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{category}</h2>
          <div className="rounded-xl border divide-y bg-card">
            {rows.map((p) => (
              <Link key={p._id} to={`/policies/${p._id}`} className="p-3 flex flex-wrap items-center gap-2 hover:bg-muted/50 cursor-pointer">
                <div className="flex-1 min-w-52">
                  <p className="text-sm font-medium">
                    {p.number && <span className="text-muted-foreground mr-1.5 tabular-nums">{p.number}</span>}{p.title}
                    {p.hasFile && <Paperclip className="inline w-3.5 h-3.5 ml-1.5 text-muted-foreground" />}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    {labelOfKind(p.kind)} · v{p.version} · effective {dayLabel(p.effectiveDate)}
                    {p.companyWide && <><Globe className="w-3 h-3 ml-1" />company-wide</>}
                  </p>
                </div>
                {p.progress && (
                  <span className={cn("text-xs tabular-nums", p.progress.done < p.progress.total ? "text-amber-700" : "text-emerald-700")}>
                    {p.progress.done}/{p.progress.total} acknowledged
                  </span>
                )}
                {p.needsMyAck ? <Badge className="text-[10px]">Read & acknowledge</Badge>
                  : p.requiresAck && <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-label="Acknowledged" />}
              </Link>
            ))}
          </div>
        </section>
      ))}

      {adding && <PolicyDialog locationId={data.locationId} isCorporate={data.isCorporate} existing={null} onClose={() => setAdding(false)} />}
    </div>
  );
}

export default function PoliciesPage() {
  return (
    <>
      <AuthLoading><div className="p-6"><Skeleton className="h-40 w-full" /></div></AuthLoading>
      <Unauthenticated><div className="p-6"><SignInButton /></div></Unauthenticated>
      <Authenticated><PoliciesInner /></Authenticated>
    </>
  );
}
