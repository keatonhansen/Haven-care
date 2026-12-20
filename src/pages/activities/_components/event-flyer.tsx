import { format, parseISO } from "date-fns";
import { Clock, MapPin } from "lucide-react";
import { FLYER_SIZE, fontStack } from "../_lib/print-themes.ts";
import type { PrintTheme } from "../_lib/print-themes.ts";
import type { PosterEvent } from "./calendar-poster.tsx";

type Props = {
  event: PosterEvent;
  theme: PrintTheme;
  tagline: string;
  details: string;
  footer: string;
};

export default function EventFlyer({ event, theme, tagline, details, footer }: Props) {
  const Ornament = theme.ornament;
  const start = parseISO(event.startTime);
  const end = parseISO(event.endTime);
  const titleSize = event.title.length > 28 ? 58 : event.title.length > 16 ? 72 : 88;

  return (
    <div
      className="relative flex flex-col overflow-hidden"
      style={{ width: FLYER_SIZE.width, height: FLYER_SIZE.height, background: theme.paper, color: theme.text, fontFamily: "Inter, sans-serif" }}
    >
      <Ornament className="absolute -right-16 -top-16" style={{ width: 320, height: 320, color: theme.accent, opacity: 0.12 }} />
      <Ornament className="absolute -bottom-20 -left-20" style={{ width: 360, height: 360, color: theme.band, opacity: 0.08 }} />

      <div className="relative flex h-[64px] items-center justify-center" style={{ background: theme.band, color: theme.bandText }}>
        <span className="text-[15px] font-semibold uppercase tracking-[0.4em]">{footer}</span>
      </div>

      <div className="relative flex flex-1 flex-col items-center px-20 pt-24 text-center">
        <Ornament style={{ width: 54, height: 54, color: theme.accent }} />
        <div className="pt-6 text-[20px] font-semibold uppercase tracking-[0.35em]" style={{ color: theme.accent }}>{tagline}</div>
        <h1
          className="text-balance pt-5"
          style={{ fontFamily: fontStack(theme.headingFont), fontSize: titleSize, fontWeight: 700, lineHeight: 1.02, color: theme.band }}
        >
          {event.title}
        </h1>

        <div className="flex items-center gap-4 pt-10">
          <span className="h-px w-24" style={{ background: theme.accent }} />
          <Ornament style={{ width: 18, height: 18, color: theme.accent }} />
          <span className="h-px w-24" style={{ background: theme.accent }} />
        </div>

        <div className="pt-10" style={{ fontFamily: fontStack(theme.headingFont), fontSize: 40, fontWeight: 600 }}>
          {format(start, "EEEE, MMMM d")}
        </div>
        <div className="flex items-center gap-2 pt-4 text-[24px]" style={{ color: theme.muted }}>
          <Clock style={{ width: 24, height: 24, color: theme.accent }} />
          {format(start, "h:mm a")} – {format(end, "h:mm a")}
        </div>
        {event.location && (
          <div className="flex items-center gap-2 pt-3 text-[24px]" style={{ color: theme.muted }}>
            <MapPin style={{ width: 24, height: 24, color: theme.accent }} />
            {event.location}
          </div>
        )}
        {details && (
          <p className="max-w-[560px] whitespace-pre-line pt-10 text-[20px] leading-relaxed">{details}</p>
        )}
      </div>

      <div className="relative h-[18px]" style={{ background: theme.accent }} />
    </div>
  );
}
