import { useState } from "react";
import { useQuery } from "convex/react";
import { format } from "date-fns";
import { BookHeart, Edit2, Printer } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { SECTIONS, filledCount, knowMeLines } from "@/convex/lifeStoryLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import KnowMePrint from "./know-me-print.tsx";
import StoryEditorDialog from "./story-editor-dialog.tsx";
import SuggestionQueue from "./suggestion-queue.tsx";
import type { LifeStoryView } from "./life-story-lib.ts";

/** Who the resident is beyond the chart: what matters, routines, history, and what helps. */
export default function LifeStoryTab({ leadId }: { leadId: Id<"leads"> }) {
  const view = useQuery(api.lifeStory.forResident, { leadId });
  const [editing, setEditing] = useState(false);

  if (view === undefined) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>;
  }
  if (view === null) {
    return <p className="text-sm text-muted-foreground">You don't have access to this resident's life story.</p>;
  }

  const sections = view.story?.sections ?? {};
  const filled = filledCount(sections);

  return (
    <div className="space-y-4">
      <div className="no-print space-y-4">
        <SuggestionQueue pending={view.pending} />

        {filled === 0 && !view.story?.preferredName ? (
          <Empty className="border rounded-xl">
            <EmptyHeader>
              <EmptyMedia variant="icon"><BookHeart /></EmptyMedia>
              <EmptyTitle>No life story yet</EmptyTitle>
              <EmptyDescription>
                Write down what matters to {view.resident.firstName}, their routines, history and what comforts them, so every caregiver can connect from day one. Family can add to it from the family portal.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setEditing(true)} className="cursor-pointer"><Edit2 className="w-4 h-4" />Start the story</Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <KnowMeCard view={view} onEdit={() => setEditing(true)} />
            <div className="grid gap-3 sm:grid-cols-2">
              {SECTIONS.filter((s) => sections[s.key]).map((s) => (
                <Card key={s.key} className="gap-2 py-4">
                  <CardHeader className="px-4"><CardTitle className="text-sm">{s.label}</CardTitle></CardHeader>
                  <CardContent className="px-4">
                    <p className="text-sm whitespace-pre-wrap break-words text-muted-foreground">{sections[s.key]}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {filled} of {SECTIONS.length} sections filled
              {view.story && ` · Updated ${format(new Date(view.story.updatedAt), "MMM d, yyyy")} by ${view.story.updatedByName}`}
            </p>
          </>
        )}
      </div>

      <KnowMePrint view={view} />
      {editing && <StoryEditorDialog leadId={leadId} view={view} onClose={() => setEditing(false)} />}
    </div>
  );
}

function KnowMeCard({ view, onEdit }: { view: LifeStoryView; onEdit: () => void }) {
  const lines = knowMeLines(view.story?.sections ?? {});
  return (
    <Card className="overflow-hidden pt-0">
      <div className="bg-primary text-primary-foreground px-5 py-4 flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-[0.2em] opacity-80">Know me</p>
          <p className="text-xl font-semibold truncate">{view.story?.preferredName ?? view.resident.firstName}</p>
          {view.story?.preferredName && <p className="text-xs opacity-80">{view.resident.name}</p>}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print card</Button>
          <Button size="sm" variant="secondary" onClick={onEdit} className="cursor-pointer"><Edit2 className="w-4 h-4" />Edit</Button>
        </div>
      </div>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">Fill in what matters, routines, comforts or dislikes to build the card.</p>
        ) : lines.map((l) => (
          <div key={l.key} className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{l.label}</p>
            <p className="text-sm break-words">{l.text}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
