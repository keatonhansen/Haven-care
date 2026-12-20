import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import StaffAuthGate from "@/components/offline/staff-auth-gate.tsx";
import SavedCopyNote from "@/components/offline/saved-copy-note.tsx";
import { useOfflineSnapshot } from "@/hooks/use-offline-snapshot.ts";
import { useCurrentUserCached } from "@/hooks/use-current-user-cached.ts";
import { addDays, format, isToday, parseISO } from "date-fns";
import { Accessibility, Bus, ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import RideCard from "./_components/ride-card.tsx";
import BookRideDialog from "./_components/book-ride-dialog.tsx";
import { dayRange } from "./_lib/rides.ts";

type View = "all" | "mine";

function TransportationInner() {
  const [day, setDay] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [bookOpen, setBookOpen] = useState(false);
  const currentUser = useCurrentUserCached();
  const isDriver = currentUser?.role === "driver";
  // Drivers land on their own run sheet; everyone else sees the whole day
  const [view, setView] = useState<View | null>(null);
  const activeView: View = view ?? (isDriver ? "mine" : "all");

  const range = useMemo(() => dayRange(day), [day]);
  const liveRides = useQuery(api.rides.listRange, range);
  const { data: rides, savedAt } = useOfflineSnapshot(`rides:${day}`, liveRides);

  const shown = useMemo(() => {
    const list = rides ?? [];
    const visible = activeView === "mine" && currentUser
      ? list.filter((r) => r.driverId === currentUser._id || !r.driverId)
      : list;
    return [...visible].sort((a, b) => a.pickupTime.localeCompare(b.pickupTime));
  }, [rides, activeView, currentUser]);

  const active = (rides ?? []).filter((r) => r.status !== "cancelled");
  const stats = [
    { label: "Rides", value: active.length, icon: Bus },
    { label: "Out now", value: active.filter((r) => r.status === "en_route" || r.status === "arrived").length, icon: Bus },
    { label: "Wheelchair van", value: active.filter((r) => r.wheelchairVan).length, icon: Accessibility },
    { label: "Escort needed", value: active.filter((r) => r.escortNeeded).length, icon: Users },
  ];

  const date = parseISO(day);
  const shift = (n: number) => setDay(format(addDays(date, n), "yyyy-MM-dd"));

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
          <Button variant="ghost" className="cursor-pointer" onClick={() => setDay(format(new Date(), "yyyy-MM-dd"))}>Today</Button>
        )}
        <div className="flex-1" />
        <Tabs value={activeView} onValueChange={(v) => setView(v as View)}>
          <TabsList className="h-11">
            <TabsTrigger value="all" className="px-4 cursor-pointer">All rides</TabsTrigger>
            <TabsTrigger value="mine" className="px-4 cursor-pointer">My run sheet</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button className="h-11 cursor-pointer" onClick={() => setBookOpen(true)}>
          <Plus className="w-4 h-4 mr-1" />Book ride
        </Button>
      </div>

      <SavedCopyNote savedAt={savedAt} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((s) => (
          <Card key={s.label} className="py-3">
            <CardContent className="px-4 flex items-center gap-3">
              <s.icon className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-2xl font-bold leading-none">{rides === undefined ? "–" : s.value}</p>
                <p className="text-xs text-muted-foreground mt-1 truncate">{s.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {rides === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : shown.length === 0 ? (
        <Empty className="border rounded-xl">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Bus /></EmptyMedia>
            <EmptyTitle>{activeView === "mine" ? "No runs for you this day" : "No rides booked"}</EmptyTitle>
            <EmptyDescription>Book a ride for a doctor visit, outing, or errand.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" className="cursor-pointer" onClick={() => setBookOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />Book ride
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => <RideCard key={r._id} ride={r} />)}
        </div>
      )}

      <BookRideDialog open={bookOpen} onClose={() => setBookOpen(false)} defaultDate={day} />
    </div>
  );
}

export default function TransportationPage() {
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Bus className="w-6 h-6 text-primary" />
          Transportation
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Resident rides and the driver's daily run sheet.
        </p>
      </div>
      <StaffAuthGate
        loading={<Skeleton className="h-40 w-full" />}
        signedOut={<div className="py-12 text-center"><SignInButton /></div>}
      >
        <TransportationInner />
      </StaffAuthGate>
    </div>
  );
}
