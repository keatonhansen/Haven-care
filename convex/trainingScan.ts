import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { canRecordTraining } from "./scanRoles.ts";
import { isStale } from "./scanInbox.ts";
import { recordSession } from "./training.ts";
import { MAX_SHEET_NAMES, TRAINING_TARGET, trainingKindValidator } from "./trainingScanLogic.ts";

const fail = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** Turns a scanned sign-in sheet or certificate into a training record for every confirmed name. */
export const recordFromScan = mutation({
  args: {
    id: v.id("scan_inbox"),
    kind: trainingKindValidator,
    title: v.string(),
    date: v.string(),
    hours: v.optional(v.number()),
    trainerName: v.string(),
    method: v.optional(v.string()),
    topics: v.array(v.string()),
    competencies: v.array(v.string()),
    orientationItems: v.array(v.string()),
    attendeeIds: v.array(v.id("users")),
    supervisorSign: v.boolean(),
  },
  handler: async (ctx, args): Promise<{ attendees: number; title: string }> => {
    const user = await getCurrentUser(ctx);
    if (!user) return fail("UNAUTHENTICATED", "Not authenticated");
    if (!(await canRecordTraining(ctx, user))) return fail("FORBIDDEN", "Only administrators, nursing and clinical managers can record training");
    const row = await ctx.db.get("scan_inbox", args.id);
    if (!row) return fail("NOT_FOUND", "That document is no longer in the inbox");
    const locationId = await resolveLocation(ctx, user, row.locationId);
    if (locationId !== row.locationId) return fail("FORBIDDEN", "That document is at another community");
    if (row.status === "filed") return fail("CONFLICT", "Already recorded");
    if (row.status === "reading" && !isStale(row)) return fail("BAD_REQUEST", "Still reading this document. Try again in a moment.");
    if (args.attendeeIds.length > MAX_SHEET_NAMES) return fail("BAD_REQUEST", `Up to ${MAX_SHEET_NAMES} attendees per sheet`);

    const { sessionId, attendees } = await recordSession(ctx, user, row.locationId, {
      kind: args.kind, date: args.date, title: args.title, hours: args.hours, trainerName: args.trainerName,
      method: args.method, topics: args.topics, competencies: args.competencies, orientationItems: args.orientationItems,
      attendeeIds: args.attendeeIds, supervisorSign: args.supervisorSign,
      notes: `From scanned ${row.source === "fax" ? "fax" : "sheet"} "${row.fileName}"`,
      storageId: row.storageId, fileName: row.fileName,
    });
    await ctx.db.patch("scan_inbox", row._id, {
      status: "filed", filedByName: user.name ?? "Staff", filedAt: new Date().toISOString(), filedTarget: TRAINING_TARGET,
      filedPersonName: `${attendees} staff`, filedSessionId: sessionId,
    });
    return { attendees, title: args.title.trim() };
  },
});
