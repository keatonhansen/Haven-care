import { useQuery } from "convex/react";
import { BookHeart } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { knowMeLines } from "@/convex/lifeStoryLogic.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";

/** Sidebar glance at the resident's life story; hidden until something has been written. */
export default function KnowMeGlance({ leadId, onOpen }: { leadId: Id<"leads">; onOpen: () => void }) {
  const view = useQuery(api.lifeStory.forResident, { leadId });
  if (!view) return null;
  const lines = knowMeLines(view.story?.sections ?? {}, 140).slice(0, 3);
  const pending = view.pending.length;
  if (lines.length === 0 && !view.story?.preferredName && pending === 0) return null;
  return (
    <Card className="gap-3 py-4 cursor-pointer hover:border-primary/50 transition-colors" onClick={onOpen}>
      <CardHeader className="px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <BookHeart className="w-4 h-4 text-primary" /> Know me
          {view.story?.preferredName && <span className="font-normal text-muted-foreground truncate">· "{view.story.preferredName}"</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 space-y-2">
        {lines.map((l) => (
          <div key={l.key}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{l.label}</p>
            <p className="text-sm break-words">{l.text}</p>
          </div>
        ))}
        {pending > 0 && <p className="text-xs font-medium text-primary">{pending} family note{pending === 1 ? "" : "s"} waiting for review</p>}
      </CardContent>
    </Card>
  );
}
