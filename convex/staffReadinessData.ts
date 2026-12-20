// Reads that turn database rows into the pure staff readiness inputs. Shared by the
// readiness score, the Shifts page, the shift status bar, Quick Assign and the matrix.
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { addDaysToDate } from "./clinicalReviewLogic.ts";
import { UTAH_TRAINING_TOPICS } from "./staffCompliance.ts";
import {
  CPE_TOPICS, cprShiftGaps, effectiveDacs, isActiveOn, latestDate,
  type CprShift, type CprShiftGap, type DacsState, type StaffReadinessInput,
} from "./staffReadinessLogic.ts";

const MAX_CERTS = 50;
const MAX_SESSIONS = 100;
const MAX_SHIFTS_PER_DAY = 300;

type Cert = Doc<"staff_certifications">;

/** Latest expiry of one certificate type: undefined = none on file, "" = on file without expiry. */
function latestCert(certs: Cert[], type: Cert["type"]): string | undefined {
  const mine = certs.filter((c) => c.type === type);
  if (mine.length === 0) return undefined;
  if (mine.some((c) => !c.expiryDate)) return "";
  return latestDate(...mine.map((c) => c.expiryDate));
}

export type StaffRecords = {
  user: Doc<"users">;
  readiness: Doc<"staff_readiness"> | null;
  certs: Cert[];
};

export async function loadStaffRecords(ctx: QueryCtx, user: Doc<"users">): Promise<StaffRecords> {
  const [readiness, certs] = await Promise.all([
    ctx.db.query("staff_readiness").withIndex("by_user", (q) => q.eq("userId", user._id)).unique(),
    ctx.db.query("staff_certifications").withIndex("by_user", (q) => q.eq("userId", user._id)).take(MAX_CERTS),
  ]);
  return { user, readiness, certs };
}

export function dacsOf(r: StaffRecords, onDate: string): DacsState {
  return effectiveDacs({
    status: r.readiness?.dacsStatus, expiresOn: r.readiness?.dacsExpiresOn, legacyExpiry: latestCert(r.certs, "background_check"),
  }, onDate);
}

/** CPR expiry from the structured record or any CPR / First Aid certificate, whichever is later. */
export const cprExpiryOf = (r: StaffRecords) =>
  latestDate(r.readiness?.cprExpiresOn, ...r.certs.filter((c) => c.type === "cpr_first_aid").map((c) => c.expiryDate));

export async function dacsFor(ctx: QueryCtx, userId: Id<"users">, onDate: string): Promise<{ user: Doc<"users">; dacs: DacsState } | null> {
  const user = await ctx.db.get("users", userId);
  if (!user) return null;
  return { user, dacs: dacsOf(await loadStaffRecords(ctx, user), onDate) };
}

/** A Type II community with a secure unit needs the 4-hour secure-unit 1:1 bucket. */
export const needsSecureHours = (loc: Doc<"locations"> | null) => !!loc?.hasSecureUnit && (loc.facilityType ?? "type_ii") === "type_ii";

/** Everything the readiness rules need for one employee. */
export async function staffReadinessInput(
  ctx: QueryCtx, user: Doc<"users">, year: number, today: string, secureRequired: boolean,
): Promise<StaffReadinessInput & { records: StaffRecords; doneTopics: string[]; hireDate?: string }> {
  const [records, orientation, sessions, training] = await Promise.all([
    loadStaffRecords(ctx, user),
    ctx.db.query("staff_orientation").withIndex("by_user", (q) => q.eq("userId", user._id)).first(),
    ctx.db.query("staff_one_on_one_sessions").withIndex("by_user_and_date", (q) => q.eq("userId", user._id)).take(MAX_SESSIONS),
    ctx.db.query("staff_training").withIndex("by_user_and_year", (q) => q.eq("userId", user._id).eq("year", year)).take(MAX_CERTS),
  ]);
  const r = records.readiness;
  const topics = new Set<string>(UTAH_TRAINING_TOPICS.map((t) => t.key));
  const hoursFor = (topic: string) => training.filter((t) => t.topic === topic).reduce((s, t) => s + (t.hoursCompleted ?? 0), 0);
  const hireDate = user.hireDate || orientation?.hireDate;
  const doneTopics = [...new Set(training.filter((t) => t.isComplete && topics.has(t.topic)).map((t) => t.topic))];
  return {
    records,
    doneTopics,
    hireDate,
    userId: user._id,
    name: user.name ?? user.email ?? "Staff",
    isAdministrator: user.role === "admin",
    dacs: dacsOf(records, today),
    tb: {
      hireDate, baselineDate: r?.tbBaselineDate, baselineResult: r?.tbBaselineResult, knownPositive: r?.tbKnownPositive,
      annualScreenDate: r?.tbAnnualScreenDate, legacyExpiry: latestCert(records.certs, "tb_test"),
    },
    orientation: {
      hireDate, items: r?.orientationItems ?? {}, signedOn: r?.orientationSignedOn,
      legacyCompletedOn: orientation?.orientationCompletedDate,
    },
    oneOnOne: {
      role: user.role, hireDate, directCare: r?.directCare,
      // Older orientation records marked the 16 hours "not required" for CNAs
      cnaExempt: r?.cnaExempt ?? (orientation && !orientation.coreTrainingRequired && user.role === "cna" ? true : undefined),
      secureRequired, sessions: sessions.map((s) => ({ hours: s.hours, secureUnit: s.secureUnit })),
      legacyHours: orientation?.coreTrainingHoursCompleted,
    },
    trainingDone: doneTopics.length,
    trainingTotal: topics.size,
    coreHours: hoursFor(CPE_TOPICS.core),
    cpeHours: hoursFor(CPE_TOPICS.cpe),
  };
}

/** Active staff of one community, excluding corporate accounts. */
export async function communityStaff(ctx: QueryCtx, locationId: Id<"locations">, max = 400): Promise<Doc<"users">[]> {
  return (await ctx.db.query("users").withIndex("by_location", (q) => q.eq("locationId", locationId)).take(max))
    .filter((u) => u.isActive !== false && u.role && u.role !== "corporate");
}

export type CprCoverage = { gaps: CprShiftGap[]; shiftCount: number; from: string; through: string };

/**
 * Checks every shift scheduled at one community from `from` for `days` days and returns the ones
 * with any stretch lacking an active CPR-certified staff member (R432-270-27(1)).
 */
export async function cprCoverage(ctx: QueryCtx, locationId: Id<"locations">, from: string, days: number): Promise<CprCoverage> {
  const through = addDaysToDate(from, days - 1);
  // The day before too, so an overnight shift can cover the early hours
  const dates = Array.from({ length: days + 1 }, (_, i) => addDaysToDate(from, i - 1));
  const shifts = (await Promise.all(
    dates.map((date) => ctx.db.query("staff_shifts").withIndex("by_date", (q) => q.eq("date", date)).take(MAX_SHIFTS_PER_DAY)),
  )).flat();

  const staff = new Map<Id<"users">, { user: Doc<"users">; cpr: string | undefined }>();
  await Promise.all([...new Set(shifts.map((s) => s.userId))].map(async (id) => {
    const u = await ctx.db.get("users", id);
    if (!u || u.locationId !== locationId) return;
    staff.set(id, { user: u, cpr: cprExpiryOf(await loadStaffRecords(ctx, u)) });
  }));

  const rows: CprShift[] = shifts.flatMap((s) => {
    const info = staff.get(s.userId);
    // Shifts after someone's last day don't count
    if (!info || (info.user.terminationDate && s.date > info.user.terminationDate)) return [];
    return [{
      id: s._id, date: s.date, startTime: s.startTime, endTime: s.endTime,
      hasCpr: isActiveOn(info.cpr, s.date), staffName: info.user.name ?? info.user.email ?? "Staff",
    }];
  });
  const inRange = (d: string) => d >= from && d <= through;
  return {
    gaps: cprShiftGaps(rows).filter((g) => inRange(g.date)),
    shiftCount: rows.filter((r) => inRange(r.date)).length,
    from, through,
  };
}
