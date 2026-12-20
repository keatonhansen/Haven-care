import { useMemo, useState } from "react";
import { addDays, format, startOfWeek } from "date-fns";
import { Copy, Printer } from "lucide-react";
import { toast } from "sonner";
import type { PlannerApartment, Absence } from "@/convex/housekeepingSections.ts";
import { roomRanges } from "@/convex/housekeepingSectionsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { runPdf } from "@/lib/pdf.ts";
import { exportSectionsPDF, type ReportSection } from "@/lib/survey-export.ts";
import { cn } from "@/lib/utils.ts";
import { dayText, labelOf, laundryToday, MESSAGE_FOOTER, SECTION_COLORS, workFor, zonesBySection, type Draft } from "../_lib/sections.ts";

type Props = { draft: Draft; apartments: PlannerApartment[]; absences: Absence[]; today: string; preparedBy: string };

const WEEK = "week";

function weekDates(today: string) {
  const monday = startOfWeek(new Date(`${today}T12:00:00`), { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, i) => format(addDays(monday, i), "yyyy-MM-dd"));
}
const dayLabel = (date: string) => format(new Date(`${date}T12:00:00`), "EEE, MMM d");
const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).getDay();

/** Mon–Sun grid of each housekeeper's apartments, including coverage for anyone marked out. */
export function WeeklySchedule({ draft, apartments, absences, today, preparedBy }: Props) {
  const dates = useMemo(() => weekDates(today), [today]);
  const days = useMemo(() => dates.map((date) => ({ date, ...workFor(draft, apartments, date, absences) })), [dates, draft, apartments, absences]);
  // Weekend columns only when someone is actually scheduled then
  const shown = days.filter((d, i) => i < 5 || d.work.some((w) => w.rooms.length + w.coverRooms.length > 0));
  const zones = zonesBySection(draft);

  const cell = (w: (typeof days)[number]["work"][number], date: string) => {
    const weekday = weekdayOf(date);
    const laundry = [...w.rooms, ...w.coverRooms.map((c) => c.item)].filter((a) => laundryToday(a, weekday)).map((a) => a.roomNumber);
    return { rooms: roomRanges(w.rooms.map((a) => a.roomNumber)), cover: w.coverRooms.length ? roomRanges(w.coverRooms.map((c) => c.item.roomNumber)) : "", laundry: laundry.length ? roomRanges(laundry) : "" };
  };

  const print = () =>
    runPdf(() => {
      const sections: ReportSection[] = draft.sections.map((_, i) => ({
        title: labelOf(draft, i),
        summary: [`Common areas (daily): ${zones[i].join(", ") || "none"}`],
        head: ["Day", "Apartments", "Covering", "Personal laundry"],
        body: shown.map((d) => {
          if (d.out.has(i)) return [dayLabel(d.date), `Out (${d.out.get(i)})`, "", ""];
          const c = cell(d.work[i], d.date);
          return [dayLabel(d.date), c.rooms, c.cover, c.laundry];
        }),
        emptyText: "Nothing scheduled",
      }));
      return exportSectionsPDF("Housekeeping weekly schedule", `Week of ${dayLabel(dates[0])}`, sections, preparedBy, { kicker: "Housekeeping", continuous: true });
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Week of {dayLabel(dates[0])}. Apartments come from each resident's cleaning plan.</p>
        <Button variant="secondary" size="sm" className="cursor-pointer" onClick={print}><Printer className="w-4 h-4" />Print PDF</Button>
      </div>
      {draft.sections.map((_, i) => (
        <Card key={i} className="py-0 gap-0 overflow-hidden">
          <div className={cn("h-1", SECTION_COLORS[i].bar)} />
          <CardContent className="p-4 space-y-3">
            <div>
              <h3 className={cn("font-semibold", SECTION_COLORS[i].text)}>{labelOf(draft, i)}</h3>
              <p className="text-xs text-muted-foreground">Common areas (daily): {zones[i].join(", ") || "none"}</p>
            </div>
            <div className="overflow-x-auto">
              <div className="grid gap-2 min-w-[640px]" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
                {shown.map((d) => {
                  const out = d.out.get(i);
                  const c = cell(d.work[i], d.date);
                  return (
                    <div key={d.date} className={cn("rounded-md border p-2 text-xs space-y-1", d.date === today && "border-primary")}>
                      <p className="font-medium">{dayLabel(d.date)}</p>
                      {out ? (
                        <p className="text-muted-foreground">Out: {out}</p>
                      ) : (
                        <>
                          <p className="break-words">{c.rooms}</p>
                          {c.cover && <p className="text-amber-700 dark:text-amber-300 break-words">Covering: {c.cover}</p>}
                          {c.laundry && <p className="text-muted-foreground break-words">Laundry: {c.laundry}</p>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Copy-ready text for each housekeeper, for one day or the whole week. */
export function TextMessages({ draft, apartments, absences, today }: Omit<Props, "preparedBy">) {
  const dates = useMemo(() => weekDates(today), [today]);
  const [pick, setPick] = useState<string>(dates.includes(today) ? today : dates[0]);
  const days = useMemo(
    () => (pick === WEEK ? dates : [pick]).map((date) => ({ date, ...workFor(draft, apartments, date, absences) })),
    [pick, dates, draft, apartments, absences],
  );

  const message = (i: number): string | null => {
    const name = labelOf(draft, i);
    if (pick !== WEEK) {
      const d = days[0];
      if (d.out.has(i)) return null;
      return `Good morning ${name}! Your assignments for ${dayText(draft, d.work[i], dayLabel(d.date), weekdayOf(d.date))}\n\n${MESSAGE_FOOTER}`;
    }
    const body = days
      .filter((d, k) => k < 5 || d.work[i].rooms.length + d.work[i].coverRooms.length > 0 || d.out.has(i))
      .map((d) => (d.out.has(i) ? `${dayLabel(d.date)}: OFF` : dayText(draft, d.work[i], dayLabel(d.date), weekdayOf(d.date))))
      .join("\n\n");
    return `Hi ${name}! Here is your schedule for the week:\n\n${body}\n\n${MESSAGE_FOOTER}`;
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied. Paste it into a text message.");
    } catch {
      toast.error("Couldn't copy. Press and hold the text to copy it instead.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Messages for</span>
        <Select value={pick} onValueChange={setPick}>
          <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            {dates.map((d) => <SelectItem key={d} value={d}>{dayLabel(d)}</SelectItem>)}
            <SelectItem value={WEEK}>Whole week</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground basis-full">Mark anyone who is out on the My day tab first so their coverage is included.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {draft.sections.map((_, i) => {
          const text = message(i);
          return (
            <Card key={i} className="py-0 gap-0 overflow-hidden">
              <div className={cn("h-1", SECTION_COLORS[i].bar)} />
              <CardContent className="p-4 space-y-2">
                <h3 className={cn("font-semibold", SECTION_COLORS[i].text)}>{labelOf(draft, i)}</h3>
                {text === null ? (
                  <p className="text-sm text-muted-foreground">Out that day ({days[0].out.get(i)}). No message needed.</p>
                ) : (
                  <>
                    <Textarea readOnly value={text} rows={pick === WEEK ? 14 : 8} className="font-mono text-xs" />
                    <Button size="sm" className="cursor-pointer" onClick={() => copy(text)}><Copy className="w-4 h-4" />Copy</Button>
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
