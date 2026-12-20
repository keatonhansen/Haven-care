import { useState } from "react";
import { Link } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { toast } from "sonner";
import { CalendarClock, Clock, Copy, Globe, HeartHandshake, Plus, Search, ShieldAlert, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { CHECK_LABELS, INTEREST_LABELS, STATUS_LABELS, hoursText, type Interest, type VolunteerStatus } from "@/convex/volunteersLogic.ts";
import CommunityPicker from "@/components/community-picker.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { cn } from "@/lib/utils.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import ProfileDialog from "./_components/profile-dialog.tsx";
import { CHECK_BADGE, monthStartLocal } from "./_lib/format.ts";

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Users; label: string; value: string | number; tone?: "amber" }) {
  return (
    <div className="rounded-xl border bg-card p-3 min-w-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5" />{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums truncate", tone === "amber" && value !== 0 && "text-amber-700 dark:text-amber-400")}>{value}</p>
    </div>
  );
}

function VolunteersInner() {
  const { homeId, choose } = useHomeCommunity();
  const [today] = useState(todayLocal);
  const data = useQuery(api.volunteers.list, { locationId: homeId, today, monthStart: monthStartLocal(today) });
  const [tab, setTab] = useState<VolunteerStatus>("active");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);

  if (data === undefined) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex justify-end"><CommunityPicker value={homeId ?? null} onChange={choose} /></div>
        <p className="text-sm text-muted-foreground">Pick a community to see its volunteers.</p>
      </div>
    );
  }

  const count = (s: VolunteerStatus) => data.rows.filter((r) => r.status === s).length;
  const q = search.trim().toLowerCase();
  const shown = data.rows.filter((r) => r.status === tab && (!q || r.name.toLowerCase().includes(q) || r.email?.includes(q)));
  const signupUrl = data.locationSlug ? `${window.location.origin}/volunteer/${data.locationSlug}` : null;

  const copyLink = async () => {
    if (!signupUrl) return;
    try {
      await navigator.clipboard.writeText(signupUrl);
      toast.success("Sign-up link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-2xl font-bold flex items-center gap-2"><HeartHandshake className="w-6 h-6 text-primary" />Volunteers</h1>
          <p className="text-sm text-muted-foreground mt-1 text-pretty">Sign-ups, background checks and the hours volunteers give.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CommunityPicker value={data.locationId} onChange={choose} />
          {signupUrl && <Button variant="secondary" onClick={copyLink} className="cursor-pointer"><Copy className="w-4 h-4" />Copy sign-up link</Button>}
          {data.canManage && <Button onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Add volunteer</Button>}
        </div>
      </div>

      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        <Stat icon={Users} label="Active volunteers" value={count("active")} />
        <Stat icon={Globe} label="New sign-ups" value={count("applied")} tone="amber" />
        <Stat icon={ShieldAlert} label="Active, check not current" value={data.needsCheck} tone="amber" />
        <Stat icon={Clock} label="Hours this month" value={hoursText(data.monthMinutes)} />
      </div>

      {data.needsCheck > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 px-4 py-3 text-sm flex items-start gap-2">
          <ShieldAlert className="size-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>{data.needsCheck === 1 ? "1 active volunteer has" : `${data.needsCheck} active volunteers have`} a background check that has expired. Renew it before their next visit.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as VolunteerStatus)}>
          <TabsList>
            {(["active", "applied", "inactive"] as const).map((s) => (
              <TabsTrigger key={s} value={s} className="cursor-pointer">{s === "applied" ? "Sign-ups" : STATUS_LABELS[s]} ({count(s)})</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search volunteers" className="pl-8" />
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><HeartHandshake /></EmptyMedia>
            <EmptyTitle>{q ? "No one matches that search" : tab === "applied" ? "No new sign-ups" : tab === "active" ? "No active volunteers yet" : "No inactive volunteers"}</EmptyTitle>
            <EmptyDescription>
              {tab === "active" && !q ? "Share the sign-up link, or add someone yourself. They become active once their background check clears." : "New website sign-ups show up here for follow-up."}
            </EmptyDescription>
          </EmptyHeader>
          {!q && tab !== "inactive" && (
            <EmptyContent className="flex-row flex-wrap justify-center">
              {signupUrl && <Button size="sm" variant="secondary" onClick={copyLink} className="cursor-pointer"><Copy className="w-4 h-4" />Copy sign-up link</Button>}
              {data.canManage && <Button size="sm" onClick={() => setAdding(true)} className="cursor-pointer"><Plus className="w-4 h-4" />Add volunteer</Button>}
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <ul className="border rounded-xl bg-card divide-y overflow-hidden">
          {shown.map((r) => (
            <li key={r._id}>
              <Link to={`/volunteers/${r._id}`} className="flex flex-col sm:flex-row sm:items-center gap-2 px-4 py-3 hover:bg-muted/40 transition-colors cursor-pointer">
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium truncate">{r.name}</span>
                    <Badge className={cn("text-[11px]", CHECK_BADGE[r.check])}>Check: {CHECK_LABELS[r.check]}</Badge>
                    {r.source === "website" && r.status === "applied" && <Badge variant="secondary" className="text-[11px]"><Globe className="size-3" />Website</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {r.interests.length ? r.interests.map((i) => INTEREST_LABELS[i as Interest] ?? i).join(", ") : "No interests listed"}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-muted-foreground sm:shrink-0">
                  {r.status === "applied" ? (
                    <span className="flex items-center gap-1"><CalendarClock className="size-3" />Signed up {dateLabel(r.createdAt.slice(0, 10))}</span>
                  ) : (
                    <>
                      <span className="flex items-center gap-1 font-medium text-foreground tabular-nums"><Clock className="size-3" />{hoursText(r.totalMinutes)}</span>
                      <span>{r.lastVisitOn ? `Last visit ${dateLabel(r.lastVisitOn)}` : "No visits yet"}</span>
                    </>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {adding && <ProfileDialog mode="add" locationId={data.locationId} onClose={() => setAdding(false)} />}
    </div>
  );
}

export default function VolunteersPage() {
  return (
    <>
      <AuthLoading><div className="p-6 max-w-5xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to manage volunteers.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated><VolunteersInner /></Authenticated>
    </>
  );
}
