import { query } from "./_generated/server";
import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";
import { canAccessLocation, getCurrentUser } from "./locationScope.ts";
import { can } from "./permissionGuard.ts";
import { isFeatureOn } from "./featureGuard.ts";
import { CODE_STATUS_SHORT } from "./codeStatusLogic.ts";
import { ASSISTANCE_LABELS } from "./evacuationLogic.ts";
import { isOutsideVisit } from "./outsideVisitLogic.ts";
import type { AreaKey, Level } from "./permissionsLogic.ts";
import type { FeatureKey } from "./featuresLogic.ts";

export type LinkTone = "default" | "warn" | "alert" | "muted";
/** One related record on a resident's profile. `tab` opens a tab on the profile; `path` opens another page. */
export type ResidentLink = {
  key: string;
  label: string;
  value: string;
  /** ISO time to show in the person's own time zone, in place of `value` */
  at?: string;
  tone: LinkTone;
  tab?: string;
  path?: string;
};

// Small, bounded reads: this runs every time a profile opens
const PEEK = 50;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

type Gate = { area?: { key: AreaKey; level: Level }; feature?: FeatureKey };
type Builder = { gate: Gate; build: (ctx: QueryCtx, lead: Doc<"leads">, nowIso: string) => Promise<ResidentLink | null> };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const BUILDERS: Builder[] = [
  {
    gate: { area: { key: "code_status", level: "view" } },
    build: async (_ctx, lead) => {
      const status = lead.advanceDirective ?? "unknown";
      return {
        key: "code_status", label: "Code status", value: CODE_STATUS_SHORT[status],
        tone: status === "unknown" ? "warn" : status === "full_code" ? "default" : "alert", tab: "medical",
      };
    },
  },
  {
    gate: { area: { key: "evacuation", level: "view" }, feature: "evacuation_roster" },
    build: async (ctx, lead) => {
      const p = await ctx.db.query("evacuation_profiles").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).first();
      return {
        key: "evacuation", label: "Evacuation", value: p ? ASSISTANCE_LABELS[p.assistance] : "Not set",
        tone: p ? (p.assistance === "two_assist" || p.assistance === "carry" ? "alert" : "default") : "warn", path: "/evacuation-roster",
      };
    },
  },
  {
    gate: { feature: "outside_appointments" },
    build: async (ctx, lead, nowIso) => {
      const upcoming = await ctx.db.query("appointments").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).order("desc").take(PEEK);
      const next = upcoming
        .filter((a) => isOutsideVisit(a.type) && a.status === "scheduled" && a.startTime >= nowIso)
        .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
      return {
        key: "appointments", label: "Next appointment", value: next ? next.title : "None booked", at: next?.startTime,
        tone: next ? "default" : "muted", tab: "appointments",
      };
    },
  },
  {
    gate: { area: { key: "hospital_stays", level: "edit" } },
    build: async (ctx, lead) => {
      const out = await ctx.db.query("resident_leaves").withIndex("by_lead_and_status", (q) => q.eq("leadId", lead._id).eq("status", "out")).first();
      return {
        key: "hospital", label: "Hospital & leave", value: out ? (out.kind === "leave" ? "Out on leave" : "Out at hospital") : "In the building",
        tone: out ? "alert" : "muted", path: "/hospital-stays",
      };
    },
  },
  {
    gate: { area: { key: "call_lights", level: "view" }, feature: "call_lights" },
    build: async (ctx, lead, nowIso) => {
      const since = new Date(new Date(nowIso).getTime() - WEEK_MS).toISOString();
      const calls = await ctx.db.query("call_lights").withIndex("by_lead_and_calledAt", (q) => q.eq("leadId", lead._id).gte("calledAt", since)).take(PEEK);
      const open = calls.filter((c) => c.status === "open").length;
      return {
        key: "call_lights", label: "Call lights", value: open ? `${open} waiting now` : `${calls.length >= PEEK ? `${PEEK}+` : calls.length} this week`,
        tone: open ? "alert" : "muted", path: "/call-lights",
      };
    },
  },
  {
    gate: { area: { key: "incidents", level: "edit" } },
    build: async (ctx, lead) => {
      const rows = await ctx.db.query("incidents").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PEEK);
      const open = rows.filter((r) => r.status !== "closed").length;
      return {
        key: "incidents", label: "Incidents", value: open ? `${open} open` : rows.length ? plural(rows.length, "report") : "None",
        tone: open ? "warn" : "muted", tab: "incidents",
      };
    },
  },
  {
    gate: { area: { key: "infection_control", level: "edit" } },
    build: async (ctx, lead) => {
      const rows = await ctx.db.query("infection_cases").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PEEK);
      const active = rows.filter((r) => r.status === "active").length;
      return {
        key: "infection", label: "Infection control", value: active ? `${active} active` : "None active",
        tone: active ? "alert" : "muted", path: "/infection-control",
      };
    },
  },
  {
    gate: { feature: "vaccines" },
    build: async (ctx, lead) => {
      const rows = await ctx.db.query("resident_vaccines").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PEEK);
      return { key: "vaccines", label: "Vaccines", value: rows.length ? plural(rows.length, "record") : "None on file", tone: rows.length ? "default" : "warn", tab: "vaccines" };
    },
  },
  {
    gate: {},
    build: async (ctx, lead) => {
      const rows = await ctx.db.query("tasks").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PEEK);
      const open = rows.filter((r) => r.status === "todo" || r.status === "in_progress").length;
      return { key: "tasks", label: "Tasks", value: open ? `${open} open` : "None open", tone: open ? "default" : "muted", tab: "tasks" };
    },
  },
  {
    gate: {},
    build: async (ctx, lead) => {
      const rows = await ctx.db.query("work_orders").withIndex("by_lead", (q) => q.eq("leadId", lead._id)).take(PEEK);
      const open = rows.filter((r) => r.status === "open" || r.status === "in_progress").length;
      return {
        key: "work_orders", label: "Work orders", value: open ? `${open} open` : "None open", tone: open ? "default" : "muted",
        path: `/work-orders?q=${encodeURIComponent(`${lead.firstName} ${lead.lastName}`)}`,
      };
    },
  },
  {
    gate: { feature: "visitors" },
    build: async (ctx, lead) => {
      const recent = await ctx.db.query("visitor_logs").withIndex("by_lead_and_signedInAt", (q) => q.eq("leadId", lead._id)).order("desc").take(10);
      const here = recent.filter((r) => r.status === "in").length;
      return { key: "visitors", label: "Visitors", value: here ? `${here} here now` : "None here", tone: here ? "default" : "muted", path: "/visitors" };
    },
  },
];

/** Every record tied to one resident that this person may open, with a one-line status for each. */
export const forResident = query({
  args: { leadId: v.string(), now: v.string() },
  handler: async (ctx, args): Promise<ResidentLink[] | null> => {
    const user = await getCurrentUser(ctx);
    if (!user?.role) return null;
    const leadId = ctx.db.normalizeId("leads", args.leadId);
    if (!leadId) return null;
    const lead = await ctx.db.get("leads", leadId);
    if (!lead || !canAccessLocation(user, lead.locationId)) return null;
    // Only current residents have the clinical tabs these links open
    if (lead.stage !== "moved_in") return [];

    const links: ResidentLink[] = [];
    for (const b of BUILDERS) {
      if (b.gate.feature && !(await isFeatureOn(ctx, lead.locationId, b.gate.feature))) continue;
      if (b.gate.area && !(await can(ctx, user, b.gate.area.key, b.gate.area.level))) continue;
      const link = await b.build(ctx, lead, args.now);
      if (link) links.push(link);
    }
    return links;
  },
});
