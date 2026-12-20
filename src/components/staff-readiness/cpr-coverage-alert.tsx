import { useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { HeartPulse } from "lucide-react";
import { format } from "date-fns";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { StatusBanner } from "@/components/status-badge.tsx";
import { localDay } from "@/lib/med-safety.ts";
import { formatTime } from "@/pages/scheduling/_lib/format.ts";

/** Red alert listing every upcoming shift with no active CPR-certified staff on duty (R432-270-27(1)). */
export default function CprCoverageAlert({ locationId, days = 14 }: { locationId?: Id<"locations">; days?: number }) {
  const { isAuthenticated } = useConvexAuth();
  const [today] = useState(() => localDay(new Date()));
  const data = useQuery(api.staffReadiness.cprCoverageCheck, isAuthenticated ? { locationId, from: today, days } : "skip");
  if (!data || data.gaps.length === 0) return null;
  const shown = data.gaps.slice(0, 6);
  return (
    <StatusBanner tone="critical" icon={HeartPulse}>
      <p className="font-semibold">
        {data.gaps.length} shift{data.gaps.length === 1 ? "" : "s"} with no CPR-certified staff on duty · R432-270-27(1)
      </p>
      <ul className="mt-1 space-y-0.5 text-xs">
        {shown.map((g) => (
          <li key={g.id}>
            {format(new Date(`${g.date}T12:00:00`), "EEE MMM d")} · {formatTime(g.startTime)}–{formatTime(g.endTime)} · {g.staffName}
            {!g.none && <span> · uncovered {g.uncovered.map((u) => `${formatTime(u.start)}–${formatTime(u.end)}`).join(", ")}</span>}
          </li>
        ))}
        {data.gaps.length > shown.length && <li>and {data.gaps.length - shown.length} more</li>}
      </ul>
      <p className="mt-1 text-xs">Schedule someone with current CPR, or update a CPR expiration in Compliance → Staff Readiness.</p>
    </StatusBanner>
  );
}
