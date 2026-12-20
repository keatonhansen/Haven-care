import { useMemo } from "react";
import { eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { POSTER_SIZE, fontStack } from "../_lib/print-themes.ts";
import type { PrintTheme } from "../_lib/print-themes.ts";

export type PosterEvent = Pick<Doc<"community_events">, "_id" | "title" | "startTime" | "endTime" | "location" | "description">;

type Props = {
  month: Date;
  events: PosterEvent[];
  theme: PrintTheme;
  title: string;
  subtitle: string;
  footer: string;
  showLocations: boolean;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PAD = 28;
const HEADER = 132;
const WEEKDAY_ROW = 26;
const FOOTER = 34;

function timeLabel(iso: string) {
  return format(parseISO(iso), "h:mma").toLowerCase().replace(":00", "");
}

export default function CalendarPoster({ month, events, theme, title, subtitle, footer, showLocations }: Props) {
  const days = useMemo(
    () => eachDayOfInterval({ start: startOfWeek(startOfMonth(month)), end: endOfWeek(endOfMonth(month)) }),
    [month],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, PosterEvent[]>();
    for (const e of events) {
      const key = format(parseISO(e.startTime), "yyyy-MM-dd");
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return map;
  }, [events]);

  const weeks = days.length / 7;
  const cellHeight = (POSTER_SIZE.height - PAD * 2 - HEADER - WEEKDAY_ROW - FOOTER) / weeks;
  const Ornament = theme.ornament;

  return (
    <div
      className="relative overflow-hidden"
      style={{ width: POSTER_SIZE.width, height: POSTER_SIZE.height, background: theme.paper, color: theme.text, padding: PAD, fontFamily: "Inter, sans-serif" }}
    >
      <div
        className="relative flex items-center justify-between overflow-hidden rounded-2xl px-10"
        style={{ height: HEADER - 14, background: theme.band, color: theme.bandText }}
      >
        <Ornament className="absolute -left-6 -top-8 opacity-15" style={{ width: 150, height: 150 }} />
        <Ornament className="absolute -bottom-10 right-40 opacity-10" style={{ width: 130, height: 130 }} />
        <div className="relative min-w-0">
          <div className="text-[13px] font-semibold uppercase tracking-[0.3em]" style={{ opacity: 0.85 }}>
            {subtitle}
          </div>
          <div className="truncate leading-none" style={{ fontFamily: fontStack(theme.headingFont), fontSize: 52, fontWeight: 700, paddingTop: 6 }}>
            {title}
          </div>
        </div>
        <div className="relative text-right">
          <div style={{ fontFamily: fontStack(theme.headingFont), fontSize: 64, fontWeight: 700, lineHeight: 1 }}>{format(month, "MMM")}</div>
          <div className="text-[15px] font-semibold tracking-[0.4em]" style={{ opacity: 0.85 }}>{format(month, "yyyy")}</div>
        </div>
      </div>

      <div className="grid grid-cols-7" style={{ height: WEEKDAY_ROW, marginTop: 14 }}>
        {WEEKDAYS.map((d) => (
          <div key={d} className="flex items-center justify-center text-[11px] font-bold uppercase tracking-[0.18em]" style={{ background: theme.weekday, color: theme.text }}>
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7" style={{ borderLeft: `1px solid ${theme.border}`, borderTop: `1px solid ${theme.border}` }}>
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const inMonth = isSameMonth(day, month);
          const list = inMonth ? (byDay.get(key) ?? []) : [];
          const dense = list.length > 3;
          return (
            <div
              key={key}
              className="overflow-hidden"
              style={{ height: cellHeight, padding: "4px 6px", background: inMonth ? theme.cell : theme.paper, borderRight: `1px solid ${theme.border}`, borderBottom: `1px solid ${theme.border}` }}
            >
              {inMonth && (
                <div style={{ fontFamily: fontStack(theme.headingFont), fontSize: 17, fontWeight: 700, color: theme.band, lineHeight: 1.1 }}>
                  {format(day, "d")}
                </div>
              )}
              <div style={{ fontSize: dense ? 9.5 : 11, lineHeight: 1.25 }}>
                {list.map((e) => (
                  <div key={e._id} className="truncate" style={{ paddingTop: 1 }}>
                    <span style={{ fontWeight: 700, color: theme.accent }}>{timeLabel(e.startTime)}</span>{" "}
                    <span>{e.title}</span>
                    {showLocations && e.location && !dense && <span style={{ color: theme.muted }}>{` · ${e.location}`}</span>}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-center gap-3 text-[12px]" style={{ height: FOOTER, color: theme.muted }}>
        <Ornament style={{ width: 13, height: 13, color: theme.accent }} />
        <span>{footer}</span>
        <Ornament style={{ width: 13, height: 13, color: theme.accent }} />
      </div>
    </div>
  );
}
