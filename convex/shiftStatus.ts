import { v } from "convex/values";
import { opsQuery as query } from "./residentServer";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { shiftValidator } from "./careCharting.ts";
import { addDays } from "./handoffLogic.ts";
import { medPassTallies } from "./medPassTally.ts";
import { emptyTallies, type PassTallies } from "./medPassLogic.ts";
import { cprCoverage } from "./staffReadinessData.ts";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PUNCHES = 500;

export type ShiftStatus = {
  locationId: string;
  onDuty: number;
  /** null when this person doesn't work the med pass */
  medPass: PassTallies | null;
  /** null when this person isn't on the handoff */
  handoffSigned: boolean | null;
  /** Shifts today or tomorrow with no active CPR-certified staff on duty (R432-270-27(1)) */
  cprGaps: number;
};

/**
 * The few numbers pinned at the top of staff pages. Each read is indexed on today's records.
 * `today` and `handoff` come from the browser so they match the person's local clock.
 */
export const summary = query({
  args: {
    locationId: v.optional(v.id("locations")),
    today: v.string(),
    tzOffsetMinutes: v.number(),
    handoff: v.object({ date: v.string(), shift: shiftValidator }),
  },
  handler: async (ctx, args): Promise<ShiftStatus | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role || user.isActive === false) return null;
    if (!DAY_RE.test(args.today) || !DAY_RE.test(args.handoff.date)) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const careStaff = await can(ctx, user, "shift_handoff", "edit");

    // Clocked in now: an open punch that started today or overnight from yesterday
    const punchesOn = (day: string) =>
      ctx.db.query("time_punches").withIndex("by_location_and_work_date", (q) => q.eq("locationId", locationId).eq("workDate", day)).take(MAX_PUNCHES);
    const [today, yesterday] = await Promise.all([punchesOn(args.today), punchesOn(addDays(args.today, -1))]);
    const onDuty = new Set([...today, ...yesterday].filter((p) => !p.clockOutAt).map((p) => p.userId)).size;

    let medPass: PassTallies | null = null;
    let handoffSigned: boolean | null = null;
    if (careStaff) {
      const residents = await ctx.db
        .query("leads")
        .withIndex("by_location_and_stage", (q) => q.eq("locationId", locationId).eq("stage", "moved_in"))
        .take(500);
      medPass = residents.length > 0 ? await medPassTallies(ctx, residents, args.today, args.tzOffsetMinutes) : emptyTallies();

      const handoff = await ctx.db
        .query("shift_handoffs")
        .withIndex("by_location_and_date_and_shift", (q) => q.eq("locationId", locationId).eq("date", args.handoff.date).eq("shift", args.handoff.shift))
        .unique();
      const ack = handoff
        ? await ctx.db.query("shift_handoff_acks").withIndex("by_handoff_and_user", (q) => q.eq("handoffId", handoff._id).eq("userId", user._id)).first()
        : null;
      handoffSigned = !!ack;
    }
    const cprGaps = (await cprCoverage(ctx, locationId, args.today, 2)).gaps.length;
    return { locationId, onDuty, medPass, handoffSigned, cprGaps };
  },
});
