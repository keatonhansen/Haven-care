import { useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { addMonths, endOfMonth, format, parseISO, startOfMonth, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty.tsx";
import { cn } from "@/lib/utils.ts";
import CalendarPoster from "./calendar-poster.tsx";
import type { PosterEvent } from "./calendar-poster.tsx";
import EventFlyer from "./event-flyer.tsx";
import { FLYER_SIZE, POSTER_SIZE, PRINT_THEMES, defaultThemeId, themeById } from "../_lib/print-themes.ts";
import { useFitScale } from "../_hooks/use-fit-scale.ts";

type Mode = "calendar" | "flyer";
const COMMUNITY = "The Abbington";

function ThemePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {PRINT_THEMES.map((t) => {
        const Icon = t.ornament;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-left text-xs transition-colors hover:bg-muted/50",
              value === t.id && "border-primary ring-2 ring-primary/30",
            )}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md" style={{ background: t.band, color: t.bandText }}>
              <Icon className="size-3.5" />
            </span>
            <span className="truncate font-medium">{t.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function ScaledPreview({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const { ref, scale } = useFitScale(width);
  return (
    <div ref={ref} className="w-full">
      <div className="overflow-hidden rounded-md shadow-lg ring-1 ring-border" style={{ width: width * scale, height: height * scale }}>
        <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: "top left" }}>{children}</div>
      </div>
    </div>
  );
}

export default function PrintStudio({ open, onClose, initialMonth }: { open: boolean; onClose: () => void; initialMonth: Date }) {
  const [mode, setMode] = useState<Mode>("calendar");
  const [month, setMonth] = useState(() => startOfMonth(initialMonth));
  const [themeId, setThemeId] = useState(() => defaultThemeId(initialMonth));
  const [title, setTitle] = useState("Activity Calendar");
  const [subtitle, setSubtitle] = useState(COMMUNITY);
  const [footer, setFooter] = useState("Everyone is welcome · Ask the front desk for details");
  const [showLocations, setShowLocations] = useState(true);
  const [flyerId, setFlyerId] = useState<string>("none");
  const [tagline, setTagline] = useState("You're invited");
  const [details, setDetails] = useState("");

  const events = useQuery(
    api.communityEvents.listByRange,
    open ? { startTime: startOfMonth(month).toISOString(), endTime: endOfMonth(month).toISOString() } : "skip",
  );
  const active: PosterEvent[] = (events ?? []).filter((e) => !e.cancelledAt);
  const flyerEvent = active.find((e) => e._id === flyerId) ?? active[0];
  const theme = themeById(themeId);

  const changeMonth = (next: Date) => {
    setMonth(next);
    setThemeId(defaultThemeId(next));
    setFlyerId("none");
  };

  const pickFlyer = (id: string) => {
    setFlyerId(id);
    setDetails(active.find((e) => e._id === id)?.description ?? "");
  };

  const canPrint = mode === "calendar" ? events !== undefined : Boolean(flyerEvent);
  const size = mode === "calendar" ? POSTER_SIZE : FLYER_SIZE;

  const poster = (
    <CalendarPoster month={month} events={active} theme={theme} title={title} subtitle={subtitle} footer={footer} showLocations={showLocations} />
  );
  const flyer = flyerEvent ? (
    <EventFlyer event={flyerEvent} theme={theme} tagline={tagline} details={details} footer={subtitle} />
  ) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="no-print max-h-[95vh] w-[min(1200px,96vw)] max-w-none overflow-y-auto sm:max-w-none">
        <DialogHeader>
          <DialogTitle>Design & print</DialogTitle>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v === "flyer" ? "flyer" : "calendar")}>
          <TabsList>
            <TabsTrigger value="calendar" className="cursor-pointer">Monthly calendar</TabsTrigger>
            <TabsTrigger value="flyer" className="cursor-pointer">Event flyer</TabsTrigger>
          </TabsList>

          <div className="grid gap-6 pt-4 lg:grid-cols-[300px_1fr]">
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-lg border p-1.5">
                <Button variant="ghost" size="icon" onClick={() => changeMonth(subMonths(month, 1))} aria-label="Previous month"><ChevronLeft className="size-4" /></Button>
                <span className="text-sm font-semibold">{format(month, "MMMM yyyy")}</span>
                <Button variant="ghost" size="icon" onClick={() => changeMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight className="size-4" /></Button>
              </div>

              <div className="space-y-2">
                <Label>Theme</Label>
                <ThemePicker value={themeId} onChange={setThemeId} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ps-community">Community name</Label>
                <Input id="ps-community" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
              </div>

              <TabsContent value="calendar" className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ps-title">Heading</Label>
                  <Input id="ps-title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ps-footer">Bottom message</Label>
                  <Input id="ps-footer" value={footer} onChange={(e) => setFooter(e.target.value)} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ps-loc" className="cursor-pointer">Show locations</Label>
                  <Switch id="ps-loc" checked={showLocations} onCheckedChange={setShowLocations} />
                </div>
              </TabsContent>

              <TabsContent value="flyer" className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Event</Label>
                  <Select value={flyerEvent?._id ?? "none"} onValueChange={pickFlyer} disabled={active.length === 0}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="No events this month" /></SelectTrigger>
                    <SelectContent>
                      {active.length === 0 && <SelectItem value="none">No events this month</SelectItem>}
                      {active.map((e) => (
                        <SelectItem key={e._id} value={e._id}>{format(parseISO(e.startTime), "MMM d")} · {e.title}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ps-tag">Tagline</Label>
                  <Input id="ps-tag" value={tagline} onChange={(e) => setTagline(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ps-details">Details</Label>
                  <Textarea id="ps-details" rows={4} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Refreshments served. Bring a friend!" />
                </div>
              </TabsContent>

              <Button className="w-full cursor-pointer" onClick={() => window.print()} disabled={!canPrint}>
                <Printer className="size-4" />Print {mode === "calendar" ? "calendar" : "flyer"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Prints on letter paper ({mode === "calendar" ? "landscape" : "portrait"}). Choose "Save as PDF" in the print window to share it digitally.
              </p>
            </div>

            <div className="min-w-0 rounded-xl bg-muted/50 p-4">
              {events === undefined ? (
                <Skeleton className="aspect-[11/8.5] w-full" />
              ) : mode === "calendar" ? (
                <ScaledPreview width={size.width} height={size.height}>{poster}</ScaledPreview>
              ) : flyer ? (
                <div className="mx-auto max-w-[520px]"><ScaledPreview width={size.width} height={size.height}>{flyer}</ScaledPreview></div>
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No events in {format(month, "MMMM")}</EmptyTitle>
                    <EmptyDescription>Add an event to the calendar, then design its flyer here.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </div>
        </Tabs>
      </DialogContent>

      {/* Full-size copy used only by the printer; the dialog itself is hidden when printing. */}
      {open && canPrint && (
        <div className="print-area hidden print:block">
          <style>{`@page { size: letter ${mode === "calendar" ? "landscape" : "portrait"}; margin: 0; }`}</style>
          {mode === "calendar" ? poster : flyer}
        </div>
      )}
    </Dialog>
  );
}
