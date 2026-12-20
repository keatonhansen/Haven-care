import { Award, Crown, Medal } from "lucide-react";
import { VALUES, VALUE_LABELS } from "@/convex/shoutoutsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { cn } from "@/lib/utils.ts";
import { VALUE_STYLE, initials, type Board } from "../_lib/board.ts";

const RANK_ICON = [Crown, Medal, Medal];

/** Top recipients for the month plus how often each value came up. */
export default function Highlights({ board, month }: { board: Board; month: string }) {
  const maxValue = Math.max(1, ...VALUES.map((v) => board.values[v]));
  return (
    <section className="rounded-2xl border bg-gradient-to-br from-amber-50 via-card to-card dark:from-amber-950/30 dark:via-card dark:to-card p-4 sm:p-5 space-y-4">
      <h2 className="font-semibold flex items-center gap-2"><Award className="size-4 text-amber-700 dark:text-amber-400" />{month} highlights</h2>
      {board.highlights.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one has been recognized yet this month. Be the first to thank someone.</p>
      ) : (
        <ol className="space-y-2">
          {board.highlights.map((h, i) => {
            const Icon = RANK_ICON[i];
            return (
              <li key={h.userId} className="flex items-center gap-3 rounded-xl bg-background/70 border px-3 py-2">
                <span className="w-5 text-center text-sm font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                <span className={cn(
                  "size-9 shrink-0 rounded-full grid place-items-center text-xs font-semibold",
                  i === 0 ? "bg-amber-200 text-amber-950" : "bg-muted text-foreground",
                )}>{initials(h.name)}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate flex items-center gap-1.5">
                    {h.name}
                    {Icon && <Icon className={cn("size-3.5 shrink-0", i === 0 ? "text-amber-700" : "text-muted-foreground")} />}
                  </p>
                  <Badge className={cn("text-[11px] mt-0.5", VALUE_STYLE[h.topValue])}>Mostly {VALUE_LABELS[h.topValue].toLowerCase()}</Badge>
                </div>
                <span className="text-sm font-semibold tabular-nums">{h.count}</span>
              </li>
            );
          })}
        </ol>
      )}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Recognized for</p>
        {VALUES.map((v) => (
          <div key={v} className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 truncate">{VALUE_LABELS[v]}</span>
            <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
              <div className={cn("h-full rounded-full", VALUE_STYLE[v])} style={{ width: `${(board.values[v] / maxValue) * 100}%` }} />
            </div>
            <span className="w-6 text-right tabular-nums text-muted-foreground">{board.values[v]}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
