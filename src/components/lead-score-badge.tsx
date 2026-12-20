import { Flame } from "lucide-react";
import type { ScoreTier } from "@/convex/leadScore.ts";
import { cn } from "@/lib/utils.ts";
import { TIER_META } from "@/lib/sales-intel.ts";

export default function LeadScoreBadge({ score, tier, className }: { score: number; tier: ScoreTier; className?: string }) {
  return (
    <span
      title={`Lead score ${score}/100 (${TIER_META[tier].label})`}
      className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", TIER_META[tier].className, className)}
    >
      {tier === "hot" && <Flame className="w-3 h-3" />}
      {score}
    </span>
  );
}
