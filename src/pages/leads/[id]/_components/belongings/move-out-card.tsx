import { useQuery } from "convex/react";
import { format } from "date-fns";
import { plural } from "@/lib/plural.ts";
import { ArrowRight, CheckCircle2, PackageOpen } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";

/** Move-Out tab summary of the belongings review, with a jump to the full list. */
export default function BelongingsMoveOutCard({ leadId, onOpen }: { leadId: Id<"leads">; onOpen: () => void }) {
  const status = useQuery(api.belongings.moveOutStatus, { leadId });
  if (!status) return null;
  const { summary, moveOutAck } = status;
  const text = summary.entries === 0
    ? "No belongings were logged for this resident."
    : moveOutAck
      ? `All ${plural(summary.entries, "entry", "entries")} reviewed and signed off by ${moveOutAck.signerName} on ${format(new Date(moveOutAck.signedAt), "MMM d, yyyy")}.`
      : `${summary.reviewed} of ${plural(summary.entries, "entry", "entries")} reviewed${summary.missing ? `, ${summary.missing} missing` : ""}. Family sign-off still needed.`;

  return (
    <Card>
      <CardContent className="pt-4 pb-4 flex items-center gap-3 flex-wrap">
        {moveOutAck ? <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" /> : <PackageOpen className="w-5 h-5 text-muted-foreground shrink-0" />}
        <div className="flex-1 min-w-48">
          <p className="text-sm font-medium">Belongings inventory</p>
          <p className="text-xs text-muted-foreground text-pretty">{text}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={onOpen} className="cursor-pointer">
          Review list<ArrowRight className="w-4 h-4" />
        </Button>
      </CardContent>
    </Card>
  );
}
