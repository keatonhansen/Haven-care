import { useState } from "react";
import { ChevronDown, Search, Users } from "lucide-react";
import type { HandoffResident } from "@/convex/handoff.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { cn } from "@/lib/utils.ts";
import ResidentHeading from "./resident-heading.tsx";
import ResidentNotes from "./resident-notes.tsx";
import type { Target } from "../_lib/target.ts";

const STABLE_PREVIEW = 8;

/** Everyone without a change this shift, each with their critical facts and an optional handoff note. */
export default function StableResidents({ residents, target }: { residents: HandoffResident[]; target: Target }) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);
  const stable = residents.filter((r) => !r.changed);
  const term = search.trim().toLowerCase();
  const matches = term
    ? stable.filter((r) => r.residentName.toLowerCase().includes(term) || (r.unitNumber ?? "").toLowerCase().includes(term))
    : stable;
  // Residents with a note always show; the rest fold away so sign-off stays within reach
  const withNotes = matches.filter((r) => r.notes.length > 0);
  const shown = expanded || term ? matches : [...withNotes, ...matches.filter((r) => r.notes.length === 0)].slice(0, Math.max(STABLE_PREVIEW, withNotes.length));
  const hidden = matches.length - shown.length;

  if (stable.length === 0) return null;
  return (
    <section aria-labelledby="stable-title" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="stable-title" className="text-lg font-semibold flex items-center gap-2 flex-1 min-w-48">
          <Users className="size-5 text-muted-foreground" />Stable residents
          <span className="text-sm font-normal text-muted-foreground">({stable.length})</span>
        </h2>
        <div className="relative w-full sm:w-64 no-print">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a resident or room" aria-label="Find a resident" className="h-11 sm:h-9 pl-8" />
        </div>
      </div>
      <Card className="py-0 gap-0 divide-y overflow-hidden" data-testid="stable-list">
        {shown.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">No resident matches "{search.trim()}".</p>
        ) : (
          shown.map((r) => (
            <div key={r.leadId} className="px-4 py-2.5 space-y-1">
              <ResidentHeading leadId={r.leadId} name={r.residentName} unit={r.unitNumber} safety={r.safety} />
              <ResidentNotes leadId={r.leadId} residentName={r.residentName} notes={r.notes} target={target} />
            </div>
          ))
        )}
        {(hidden > 0 || (expanded && !term && matches.length > STABLE_PREVIEW)) && (
          <Button variant="ghost" onClick={() => setExpanded((e) => !e)} className="no-print w-full rounded-none h-11 cursor-pointer">
            <ChevronDown className={cn("size-4 mr-1 transition-transform", expanded && "rotate-180")} />
            {expanded ? "Show fewer" : `Show all ${matches.length} stable residents`}
          </Button>
        )}
      </Card>
    </section>
  );
}
