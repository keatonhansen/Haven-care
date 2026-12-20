import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, isCorporate } from "./locationScope.ts";
import { addDays } from "./timeClockLogic.ts";
import { isCnaShift, rulesFor, weekCoverage, type CoverageKind, type CoverageShift, type DayCoverage, type FacilityType } from "./coverageLogic.ts";

const MAX_SHIFTS_PER_DAY = 300;

export type WeekCoverage = {
  locationId: Id<"locations">;
  locationName: string;
  facilityType: FacilityType;
  hasSecureUnit: boolean;
  canEditSettings: boolean;
  rules: CoverageKind[];
  days: DayCoverage[];
};

/** Shift coverage gaps for one community's week (R432-270-14, 15, 26). */
export const forWeek = query({
  args: { weekStart: v.string(), locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args): Promise<WeekCoverage | null> => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = isCorporate(user) ? args.locationId : user.locationId;
    if (!locationId) return null;
    const location = await ctx.db.get(locationId);
    if (!location) return null;

    const dates = Array.from({ length: 7 }, (_, i) => addDays(args.weekStart, i));
    // Include the day before so overnight shifts count toward Monday morning
    const shiftDays = await Promise.all(
      [addDays(args.weekStart, -1), ...dates].map((date) =>
        ctx.db.query("staff_shifts").withIndex("by_date", (q) => q.eq("date", date)).take(MAX_SHIFTS_PER_DAY),
      ),
    );
    const shifts = shiftDays.flat();

    const staffIds = [...new Set(shifts.map((s) => s.userId))];
    const staff = new Map<Id<"users">, { user: Doc<"users">; cprExpiries: string[] }>();
    await Promise.all(staffIds.map(async (id) => {
      const u = await ctx.db.get(id);
      if (!u || u.locationId !== locationId) return;
      const certs = await ctx.db.query("staff_certifications")
        .withIndex("by_user_and_type", (q) => q.eq("userId", id).eq("type", "cpr_first_aid")).take(20);
      staff.set(id, { user: u, cprExpiries: certs.flatMap((c) => (c.expiryDate ? [c.expiryDate] : [])) });
    }));

    const coverageShifts: CoverageShift[] = shifts.flatMap((s) => {
      const info = staff.get(s.userId);
      if (!info) return [];
      // Shifts after someone's last day don't count
      if (info.user.terminationDate && s.date > info.user.terminationDate) return [];
      return [{
        date: s.date, startTime: s.startTime, endTime: s.endTime,
        isCna: isCnaShift(info.user.role, s.role),
        hasCpr: info.cprExpiries.some((exp) => exp >= s.date),
        secureUnit: !!s.secureUnit,
      }];
    });

    const facility = { facilityType: location.facilityType ?? "type_ii", hasSecureUnit: !!location.hasSecureUnit } as const;
    return {
      locationId,
      locationName: location.name,
      ...facility,
      canEditSettings: user.role === "admin" || isCorporate(user),
      rules: rulesFor(facility),
      days: weekCoverage(dates, coverageShifts, facility),
    };
  },
});
