import { HeartPulse } from "lucide-react";
import { CODE_STATUS_SHORT } from "@/convex/codeStatusLogic.ts";
import type { StoredDirective } from "@/convex/codeStatusLogic.ts";
import { CODE_STATUS_COLORS } from "@/lib/code-status.ts";
import { cn } from "@/lib/utils.ts";

/** The resident's code status as a bold pill. Shows "Code status not on file" when missing. */
export default function CodeStatusBadge({ status, className }: { status: StoredDirective | null | undefined; className?: string }) {
  const s = status ?? "unknown";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap", CODE_STATUS_COLORS[s], className)}>
      <HeartPulse className="w-3 h-3" />
      {s === "unknown" ? "Code status not on file" : CODE_STATUS_SHORT[s]}
    </span>
  );
}
