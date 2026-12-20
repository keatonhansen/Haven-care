import { Badge } from "@/components/ui/badge.tsx";
import type { ReqStatus } from "@/convex/trainingLogic.ts";
import { cn } from "@/lib/utils.ts";
import { STATUS_META } from "../_lib/status.ts";

export default function StatusBadge({ status, className }: { status: ReqStatus; className?: string }) {
  const meta = STATUS_META[status];
  return <Badge className={cn("text-xs font-medium border-0", meta.className, className)}>{meta.label}</Badge>;
}
