import { format } from "date-fns";
import { History } from "lucide-react";
import { SYSTEMS } from "@/convex/integrationsLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { cn } from "@/lib/utils.ts";
import type { Overview } from "../_lib/types.ts";

const LABEL = Object.fromEntries(SYSTEMS.map((s) => [s.key, s.label]));

/** Recent setup changes, and later sync runs and errors, newest first. */
export default function SyncLog({ events }: { events: Overview["events"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><History className="size-4 text-primary" /> Sync log</CardTitle>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon"><History /></EmptyMedia>
              <EmptyTitle>Nothing yet</EmptyTitle>
              <EmptyDescription>Setup changes and sync results will show here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y">
            {events.map((e) => (
              <li key={e._id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="text-xs text-muted-foreground w-32 shrink-0">{format(new Date(e.at), "MMM d, h:mm a")}</span>
                <span className="font-medium shrink-0">{LABEL[e.system]}</span>
                <span className={cn("min-w-0 flex-1 break-words", e.kind === "error" && "text-red-700")}>{e.message}</span>
                {e.byName && <span className="text-xs text-muted-foreground">{e.byName}</span>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
