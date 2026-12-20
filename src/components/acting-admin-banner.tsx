import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Crown } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { dayLabel, todayLocal } from "@/pages/time-clock/_lib/format.ts";

/** Dashboard banner shown to everyone while an acting administrator is in charge. */
export default function ActingAdminBanner({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.actingAdmin.overview, { locationId, today });
  const a = data?.active;
  if (!a) return null;
  return (
    <Link to="/leadership" className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2.5 hover:bg-primary/10 cursor-pointer">
      <Crown className="w-4 h-4 text-primary shrink-0" />
      <p className="flex-1 text-sm">
        <span className="font-medium">{a.actingName}</span> is acting administrator through {dayLabel(a.endDate)}
        <span className="text-muted-foreground"> · {a.absentName} is away</span>
      </p>
      {a.actingPhone && <span className="text-xs font-medium text-primary">{a.actingPhone}</span>}
    </Link>
  );
}
