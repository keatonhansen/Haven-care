import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { ListOrdered } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";

/** Shows a lead's place in line when they're on the waitlist. */
export default function WaitlistBadge({ leadId }: { leadId: Id<"leads"> }) {
  const w = useQuery(api.waitlist.forLead, { leadId });
  if (!w?.entry) return null;
  return (
    <Link to="/census?tab=waitlist" className="cursor-pointer">
      <Badge className="gap-1 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 hover:opacity-80">
        <ListOrdered className="w-3 h-3" />
        {w.entry.status === "offered" ? "Apartment offered" : `Waitlist #${w.position} of ${w.total}`}
      </Badge>
    </Link>
  );
}
