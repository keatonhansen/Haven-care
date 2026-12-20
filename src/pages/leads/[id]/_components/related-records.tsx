import { useState } from "react";
import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ArrowUpRight, Link2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { LinkTone, ResidentLink } from "@/convex/residentLinks.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";

const TONE_DOT: Record<LinkTone, string> = {
  default: "bg-primary",
  warn: "bg-amber-500",
  alert: "bg-red-500",
  muted: "bg-muted-foreground/30",
};

/** Everything tied to this resident, one tap away: tabs on this profile or the matching page. */
export default function RelatedRecords({ leadId, onOpenTab }: { leadId: Id<"leads">; onOpenTab: (tab: string) => void }) {
  const navigate = useNavigate();
  // Fixed per visit so the query stays cached instead of re-running every render
  const [now] = useState(() => new Date().toISOString());
  const links = useQuery(api.residentLinks.forResident, { leadId, now });

  if (links === null || (links && links.length === 0)) return null;

  const open = (l: ResidentLink) => {
    if (l.tab) {
      onOpenTab(l.tab);
      return;
    }
    if (l.path) navigate(l.path);
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5 text-primary" />At a glance</CardTitle>
      </CardHeader>
      <CardContent className="px-2">
        {links === undefined ? (
          <div className="space-y-2 px-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div>
        ) : (
          <ul className="divide-y">
            {links.map((l) => (
              <li key={l.key}>
                <button
                  onClick={() => open(l)}
                  className="group w-full flex items-center gap-2.5 px-2 py-2 rounded-md text-left hover:bg-accent transition-colors cursor-pointer"
                >
                  <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", TONE_DOT[l.tone])} />
                  <span className="text-xs text-muted-foreground w-28 shrink-0">{l.label}</span>
                  <span className={cn("text-sm flex-1 min-w-0 truncate", l.tone === "muted" && "text-muted-foreground", l.tone === "alert" && "font-medium")}>
                    {l.at ? `${format(new Date(l.at), "MMM d, h:mm a")} · ${l.value}` : l.value}
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
