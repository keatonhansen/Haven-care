import { v } from "convex/values";
import { query } from "./_generated/server";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";

// Bounded reads: a resident's record never needs more than this to show their moves
const MAX_ROWS = 200;

export type MoveEvent = {
  key: string;
  /** ISO timestamp or YYYY-MM-DD */
  at: string;
  kind: "stage" | "room" | "move_in" | "move_out";
  text: string;
  by: string | null;
};

const STAGE_TEXT: Record<string, string> = {
  inquiry: "Inquiry", tour: "Tour", application: "Application", approved: "Approved", moved_in: "Moved in", moved_out: "Moved out",
};

/** Stage changes, room changes and move dates for one resident, newest first. */
export const moves = query({
  args: { leadId: v.string() },
  handler: async (ctx, args): Promise<MoveEvent[] | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const leadId = ctx.db.normalizeId("leads", args.leadId);
    if (!leadId) return null;
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;

    const [activities, logs] = await Promise.all([
      ctx.db.query("activities").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_ROWS),
      ctx.db.query("audit_logs").withIndex("by_lead", (q) => q.eq("leadId", leadId)).order("desc").take(MAX_ROWS),
    ]);
    const userIds = [...new Set(activities.filter((a) => a.type === "stage_change").map((a) => a.userId))];
    const people = await Promise.all(userIds.map((id) => ctx.db.get("users", id)));
    const nameOf = new Map(people.filter((p) => p !== null).map((p) => [p._id, p.name ?? p.email ?? null]));

    const events: MoveEvent[] = [];
    for (const a of activities) {
      if (a.type !== "stage_change") continue;
      const stage = /to (\w+)/.exec(a.content)?.[1];
      events.push({
        key: a._id, at: new Date(a._creationTime).toISOString(), kind: "stage",
        text: stage && STAGE_TEXT[stage] ? `Stage: ${STAGE_TEXT[stage]}` : a.content, by: nameOf.get(a.userId) ?? null,
      });
    }
    for (const l of logs) {
      const roomEdit = l.resourceType === "room" || (l.action === "lead.update" && /unitNumber/.test(l.description));
      if (!roomEdit) continue;
      const after = l.action === "lead.update" && l.after ? (JSON.parse(l.after) as { unitNumber?: string }).unitNumber : undefined;
      events.push({
        key: l._id, at: new Date(l._creationTime).toISOString(), kind: "room",
        text: after !== undefined ? (after ? `Room set to ${after}` : "Room cleared") : l.description, by: l.userName ?? null,
      });
    }
    if (lead.moveInDate) events.push({ key: "move_in", at: lead.moveInDate, kind: "move_in", text: "Move-in date", by: null });
    if (lead.moveOutDate) events.push({ key: "move_out", at: lead.moveOutDate, kind: "move_out", text: "Move-out date", by: null });
    return events.sort((a, b) => b.at.localeCompare(a.at));
  },
});
