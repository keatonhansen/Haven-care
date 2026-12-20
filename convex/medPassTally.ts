import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { tallyDoses, type PassTallies } from "./medPassLogic.ts";
import { leavesDuring } from "./residentLeaves.ts";
import { awayAt, localDayBounds, windowInstant } from "./residentLeavesLogic.ts";

/**
 * Scheduled doses per window for one local day, skipping residents who are out unless charted.
 * Shared by the dashboard and the shift status bar so both show the same numbers.
 */
export async function medPassTallies(
  ctx: QueryCtx,
  residents: Doc<"leads">[],
  localToday: string,
  tzOffsetMinutes: number,
  todayAdmins?: Doc<"med_administrations">[],
): Promise<PassTallies> {
  const bounds = localDayBounds(localToday, tzOffsetMinutes);
  const [residentMeds, leaves, admins] = await Promise.all([
    Promise.all(
      residents.map((r) =>
        ctx.db.query("medications").withIndex("by_lead_and_active", (q) => q.eq("leadId", r._id).eq("isActive", true)).collect(),
      ),
    ),
    leavesDuring(ctx, residents, bounds.start, bounds.end),
    todayAdmins ?? ctx.db.query("med_administrations").withIndex("by_date", (q) => q.eq("date", localToday)).collect(),
  ]);
  return tallyDoses(residentMeds.flat(), admins, localToday, (med, tw) => {
    const at = windowInstant(localToday, tw, tzOffsetMinutes);
    return !!at && (leaves.get(med.leadId) ?? []).some((l) => awayAt(l, at));
  });
}
