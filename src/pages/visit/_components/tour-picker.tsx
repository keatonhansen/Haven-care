import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { CalendarX } from "lucide-react";

type Props = {
  slug: string;
  value: string | undefined;
  onChange: (start: string) => void;
};

const FIVE_MIN = 5 * 60_000;

const dayLabel = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    date: date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  };
};

/** Pick a day, then one of the open tour times at the community. */
export default function TourPicker({ slug, value, onChange }: Props) {
  // Rounded so the query result is shared and cached instead of changing every render
  const [nowMs] = useState(() => Math.floor(Date.now() / FIVE_MIN) * FIVE_MIN);
  const data = useQuery(api.webInquiry.tourTimes, { slug, nowMs });
  const [pickedDay, setPickedDay] = useState<string | null>(null);

  if (data === undefined) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2 overflow-hidden">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-16 shrink-0" />)}</div>
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (!data || data.days.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        <CalendarX className="h-5 w-5 shrink-0" />
        No tour times are open in the next two weeks. Send us a question instead and we'll find a time that works.
      </div>
    );
  }

  const selectedDay = data.days.find((d) => d.slots.some((s) => s.start === value))?.day;
  const day = data.days.find((d) => d.day === (pickedDay ?? selectedDay)) ?? data.days[0];

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {data.days.map((d) => {
          const l = dayLabel(d.day);
          const active = d.day === day.day;
          return (
            <button
              key={d.day}
              type="button"
              onClick={() => setPickedDay(d.day)}
              className={cn(
                "shrink-0 w-[68px] rounded-lg border px-2 py-2 text-center transition-colors cursor-pointer",
                active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50",
              )}
            >
              <span className="block text-[11px] uppercase tracking-wide opacity-80">{l.weekday}</span>
              <span className="block text-sm font-semibold">{l.date}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {day.slots.map((s) => (
          <button
            key={s.start}
            type="button"
            onClick={() => onChange(s.start)}
            className={cn(
              "rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer",
              value === s.start ? "border-primary bg-primary/10 text-primary ring-1 ring-primary" : "bg-card hover:border-primary/50",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Times are local to the community. Tours take about 45 minutes.</p>
    </div>
  );
}
