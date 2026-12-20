import { useQuery } from "convex/react";
import { format } from "date-fns";
import { Sparkles } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";

// Friendly wording for why this week's summary is missing; never the developer message.
function statusNote(status: string | null, code: string | null, hasSummary: boolean): string | null {
  if (status === "running") return "This week's summary is being written. Check back shortly.";
  if (status !== "failed" && status !== "cancelled") return null;
  const unavailable = ["out_of_credits", "agent_not_found", "agent_unavailable", "hercules_auth_required", "client_upgrade_required", "invalid_api_key"];
  const busy = ["agent_daily_limit_reached", "rate_limited", "end_user_rate_limited"];
  const reason = code && unavailable.includes(code)
    ? "The summary service is not available right now."
    : code && busy.includes(code)
      ? "The summary service is busy right now."
      : "We couldn't write this week's summary.";
  return hasSummary ? `${reason} Showing the last one we wrote.` : `${reason} The care team's updates below are still current.`;
}

export default function FamilyWeeklySummary({ leadId, firstName }: { leadId: Id<"leads">; firstName: string }) {
  const data = useQuery(api.familyDigests.latestForResident, { leadId });

  if (data === undefined) return <Skeleton className="h-28 w-full" />;
  const note = statusNote(data.latestStatus, data.latestErrorCode, data.summary !== null);
  if (!data.summary && !note) return null;

  return (
    <section className="rounded-xl border border-primary/20 bg-primary/5 p-4" aria-label="Weekly summary">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles className="w-4 h-4 text-primary" />
        <h4 className="font-semibold text-sm">{firstName}&apos;s week</h4>
        {data.summary && (
          <span className="ml-auto text-xs text-muted-foreground">
            {format(new Date(data.summary.writtenAt), "MMMM d, yyyy")}
          </span>
        )}
      </div>
      {data.summary && (
        <p className="text-sm leading-relaxed whitespace-pre-line">{data.summary.text}</p>
      )}
      {data.summary?.stoppedEarly && (
        <p className="text-xs text-muted-foreground mt-2">This summary stopped early.</p>
      )}
      {note && <p className="text-xs text-muted-foreground mt-2" role="status">{note}</p>}
      <p className="text-xs text-muted-foreground mt-2">
        Written automatically each week from the care team&apos;s updates. Questions? Send a message to the care team.
      </p>
    </section>
  );
}
