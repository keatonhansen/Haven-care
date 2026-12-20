import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, Authenticated, AuthLoading, Unauthenticated } from "convex/react";
import { addDays, format, isToday, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, LayoutGrid, Search, Shirt, Sparkles, SprayCan } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { BoardRow } from "@/convex/housekeeping.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import RoomCard from "./_components/room-card.tsx";
import SectionPlanner from "./_components/section-planner.tsx";
import CommunityPicker from "@/components/community-picker.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { todayString } from "./_lib/housekeeping.ts";

type Filter = "todo" | "done" | "laundry" | "all";

const PLAN_EDITORS = new Set(["corporate", "admin", "housekeeper", "nursing"]);

const hasOpenTask = (r: BoardRow) => (r.cleaningDue && !r.cleaning) || (r.laundryDue && !r.laundry);
const hasDueTask = (r: BoardRow) => r.cleaningDue || r.laundryDue;

const FILTERS: Record<Filter, (r: BoardRow) => boolean> = {
  todo: hasOpenTask,
  done: (r) => hasDueTask(r) && !hasOpenTask(r),
  laundry: (r) => r.laundryService,
  all: () => true,
};

const EMPTY_TEXT: Record<Filter, { title: string; body: string }> = {
  todo: { title: "All caught up", body: "Every room scheduled for this day is done or skipped." },
  done: { title: "Nothing finished yet", body: "Rooms you mark done will show up here." },
  laundry: { title: "No residents with laundry service", body: "Turn on laundry from a resident's cleaning plan." },
  all: { title: "No current residents", body: "Residents appear here once they've moved in." },
};

function HousekeepingInner() {
  // Optional ?date=YYYY-MM-DD&view=all lets other pages deep-link to a specific day
  const [params] = useSearchParams();
  const initialDate = params.get("date");
  const initialView = params.get("view");
  const [day, setDay] = useState(() => (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayString()));
  const [filter, setFilter] = useState<Filter>(() => (initialView && initialView in FILTERS ? (initialView as Filter) : "todo"));
  const [search, setSearch] = useState("");
  const currentUser = useQuery(api.users.getCurrentUser);
  const rows = useQuery(api.housekeeping.board, { date: day });
  const canEditPlan = PLAN_EDITORS.has(currentUser?.role ?? "");

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (rows ?? [])
      .filter(FILTERS[filter])
      .filter((r) => !term || r.residentName.toLowerCase().includes(term) || (r.unitNumber ?? "").toLowerCase().includes(term));
  }, [rows, filter, search]);

  const stats = useMemo(() => {
    const list = rows ?? [];
    const cleaningDue = list.filter((r) => r.cleaningDue);
    const laundryDue = list.filter((r) => r.laundryDue);
    const tasks = cleaningDue.length + laundryDue.length;
    const finished = cleaningDue.filter((r) => r.cleaning).length + laundryDue.filter((r) => r.laundry).length;
    return {
      cleaningDue: cleaningDue.length,
      cleaningLeft: cleaningDue.filter((r) => !r.cleaning).length,
      laundryDue: laundryDue.length,
      laundryLeft: laundryDue.filter((r) => !r.laundry).length,
      skipped: list.filter((r) => r.cleaning?.status === "skipped" || r.laundry?.status === "skipped").length,
      percent: tasks ? Math.round((finished / tasks) * 100) : 0,
      tasks,
      finished,
    };
  }, [rows]);

  const date = parseISO(day);
  const shift = (n: number) => setDay(format(addDays(date, n), "yyyy-MM-dd"));

  const tiles = [
    { label: "Rooms left", value: `${stats.cleaningLeft} of ${stats.cleaningDue}`, icon: Sparkles },
    { label: "Laundry left", value: `${stats.laundryLeft} of ${stats.laundryDue}`, icon: Shirt },
    { label: "Skipped", value: String(stats.skipped), icon: SprayCan },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => shift(-1)} aria-label="Previous day">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="px-3 min-w-40 text-center">
            <p className="font-semibold leading-tight">{isToday(date) ? "Today" : format(date, "EEEE")}</p>
            <p className="text-xs text-muted-foreground">{format(date, "MMMM d, yyyy")}</p>
          </div>
          <Button variant="secondary" size="icon" className="h-11 w-11 cursor-pointer" onClick={() => shift(1)} aria-label="Next day">
            <ChevronRight className="w-5 h-5" />
          </Button>
        </div>
        {!isToday(date) && (
          <Button variant="ghost" className="cursor-pointer" onClick={() => setDay(todayString())}>Today</Button>
        )}
        <div className="flex-1" />
        <div className="relative w-full sm:w-60">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Apartment or name" className="h-11 pl-9" />
        </div>
      </div>

      <Card className="py-4">
        <CardContent className="px-4 space-y-4">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="text-sm text-muted-foreground">{isToday(date) ? "Today's progress" : "Progress"}</p>
              <p className="text-3xl font-bold leading-tight">{rows === undefined ? "–" : `${stats.percent}%`}</p>
            </div>
            <p className="text-sm text-muted-foreground">{stats.finished} of {stats.tasks} tasks</p>
          </div>
          <Progress value={stats.percent} className="h-2.5" />
          <div className="grid grid-cols-3 gap-3">
            {tiles.map((t) => (
              <div key={t.label} className="flex items-center gap-2 min-w-0">
                <t.icon className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold leading-none">{rows === undefined ? "–" : t.value}</p>
                  <p className="text-xs text-muted-foreground mt-1 truncate">{t.label}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList className="h-11 w-full sm:w-auto grid grid-cols-4 sm:inline-flex">
          <TabsTrigger value="todo" className="px-4 cursor-pointer">To do</TabsTrigger>
          <TabsTrigger value="done" className="px-4 cursor-pointer">Done</TabsTrigger>
          <TabsTrigger value="laundry" className="px-4 cursor-pointer">Laundry</TabsTrigger>
          <TabsTrigger value="all" className="px-4 cursor-pointer">All rooms</TabsTrigger>
        </TabsList>
      </Tabs>

      {rows === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        </div>
      ) : shown.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Sparkles /></EmptyMedia>
            <EmptyTitle>{search ? "No matching rooms" : EMPTY_TEXT[filter].title}</EmptyTitle>
            <EmptyDescription>{search ? "Try a different apartment number or name." : EMPTY_TEXT[filter].body}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => <RoomCard key={r.leadId} row={r} date={day} canEditPlan={canEditPlan} />)}
        </div>
      )}
    </div>
  );
}

export default function HousekeepingPage() {
  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-primary" />
          Housekeeping & Laundry
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          The day's room cleaning and laundry by apartment, and how apartments are split among housekeepers.
        </p>
      </div>
      <AuthLoading><Skeleton className="h-40 w-full" /></AuthLoading>
      <Unauthenticated><div className="py-12 text-center"><SignInButton /></div></Unauthenticated>
      <Authenticated><HousekeepingModes /></Authenticated>
    </div>
  );
}

type Mode = "rooms" | "sections";

function HousekeepingModes() {
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "sections" ? "sections" : "rooms";
  const { homeId, choose, isCorporate } = useHomeCommunity();
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");
  // Corporate has no community of their own, so sections default to the first one
  const locationId = homeId ?? (isCorporate ? locations?.[0]?._id : undefined);

  const setMode = (m: Mode) => {
    const next = new URLSearchParams(params);
    if (m === "sections") next.set("mode", "sections");
    else next.delete("mode");
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <TabsList className="h-11">
            <TabsTrigger value="rooms" className="px-4 cursor-pointer"><Sparkles className="w-4 h-4" />Daily rooms</TabsTrigger>
            <TabsTrigger value="sections" className="px-4 cursor-pointer"><LayoutGrid className="w-4 h-4" />Sections</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex-1" />
        {mode === "sections" && <CommunityPicker value={locationId ?? null} onChange={choose} />}
      </div>
      {mode === "rooms" ? <HousekeepingInner /> : <SectionPlanner locationId={locationId} />}
    </div>
  );
}
