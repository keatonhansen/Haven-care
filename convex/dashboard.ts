import { stableToken } from "./authIdentity";
import { opsQuery as query } from "./residentServer";
import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { unreadFamilyMessageCount, unreadStaffMessageCount } from "./unreadCounts.ts";
import { emptyTallies, type PassTallies } from "./medPassLogic.ts";
import { medPassTallies } from "./medPassTally.ts";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getUser(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

type Stage = Doc<"leads">["stage"];

export type DashboardSummary = {
  // Occupancy
  currentResidents: number;
  totalRooms: number;
  occupancyRate: number;
  // Pipeline
  activeLeads: number;
  stageCounts: Record<Stage, number>;
  toursToday: number;
  appointmentsToday: { id: string; title: string; type: string; startTime: string; leadName: string | null }[];
  // Tasks
  overdueTasks: number;
  urgentTasks: number;
  activeTasks: number;
  // Work orders
  openWorkOrders: number;
  urgentWorkOrders: number;
  recentWorkOrders: { id: string; description: string; priority: string; orderType: string; residentName: string | null; status: string }[];
  // Dining
  pendingDiningOrders: number;
  // Messages
  unreadMessages: number;
  unreadFamilyMessages: number;
  // Incidents (counts come from incidents.statusCounts so they match the Incidents page)
  recentIncidents: { id: string; residentName: string | null; incidentType: string; severity: string; incidentDate: string }[];
  // Documents awaiting signature for current residents
  pendingDocSignatures: number;
  // Med pass: scheduled doses per window for the local day; the page splits them into due/overdue by the clock
  medPass: PassTallies;
};

const EMPTY_STAGES: Record<Stage, number> = { inquiry: 0, tour: 0, application: 0, approved: 0, moved_in: 0, moved_out: 0 };

const EMPTY_SUMMARY: DashboardSummary = {
  currentResidents: 0, totalRooms: 0, occupancyRate: 0,
  activeLeads: 0, stageCounts: EMPTY_STAGES, toursToday: 0, appointmentsToday: [],
  overdueTasks: 0, urgentTasks: 0, activeTasks: 0,
  openWorkOrders: 0, urgentWorkOrders: 0, recentWorkOrders: [],
  pendingDiningOrders: 0,
  unreadMessages: 0, unreadFamilyMessages: 0,
  recentIncidents: [],
  pendingDocSignatures: 0,
  medPass: emptyTallies(),
};

// Every read below goes through an index on open/pending/today records, so the cost
// tracks today's workload rather than the full history of each table.
export const getSummary = query({
  args: {
    locationId: v.optional(v.id("locations")),
    // The staff member's local calendar day and getTimezoneOffset(), so the med pass matches the Med Pass page
    today: v.optional(v.string()),
    tzOffsetMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<DashboardSummary> => {
    const user = await getUser(ctx);
    if (!user) return EMPTY_SUMMARY;
    // Corporate staff can narrow to one community; everyone else is fixed to their own
    const isCorp = user.role === "corporate";
    const locationId = isCorp ? args.locationId : user.locationId;
    const corporate = isCorp && !locationId;
    // Location staff with no community assigned see nothing resident-related
    if (!corporate && !locationId) return EMPTY_SUMMARY;

    const todayStr = new Date().toISOString().slice(0, 10);
    const localToday = args.today && DAY_RE.test(args.today) ? args.today : todayStr;
    const tz = args.tzOffsetMinutes ?? 0;
    const todayStart = `${todayStr}T00:00:00.000Z`;
    const todayEnd = `${todayStr}T23:59:59.999Z`;

    const leadsQuery = () =>
      corporate || !locationId
        ? ctx.db.query("leads").collect()
        : ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
    const roomsQuery = () =>
      corporate || !locationId
        ? ctx.db.query("rooms").collect()
        : ctx.db.query("rooms").withIndex("by_location", (q) => q.eq("locationId", locationId)).collect();
    const tasksIn = (status: Doc<"tasks">["status"]) =>
      ctx.db.query("tasks").withIndex("by_status", (q) => q.eq("status", status)).collect();
    const workOrdersIn = (status: Doc<"work_orders">["status"]) =>
      ctx.db.query("work_orders").withIndex("by_status", (q) => q.eq("status", status)).collect();
    const incidentsIn = (status: Doc<"incidents">["status"]) =>
      ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", status)).collect();

    const [
      leads,
      rooms,
      openTasks,
      openWorkOrdersRaw,
      openIncidentsRaw,
      pendingDining,
      todayAppointmentsRaw,
      sentDocuments,
      todayAdmins,
      unreadMessages,
    ] = await Promise.all([
      leadsQuery(),
      roomsQuery(),
      Promise.all([tasksIn("todo"), tasksIn("in_progress")]).then((l) => l.flat()),
      Promise.all([workOrdersIn("open"), workOrdersIn("in_progress")]).then((l) => l.flat()),
      Promise.all([incidentsIn("open"), incidentsIn("under_review")]).then((l) => l.flat()),
      ctx.db.query("dining_orders").withIndex("by_status", (q) => q.eq("status", "pending")).take(200),
      ctx.db.query("appointments")
        .withIndex("by_start", (q) => q.gte("startTime", todayStart).lte("startTime", todayEnd))
        .take(200),
      ctx.db.query("documents").withIndex("by_status", (q) => q.eq("status", "sent")).take(1000),
      ctx.db.query("med_administrations").withIndex("by_date", (q) => q.eq("date", localToday)).collect(),
      unreadStaffMessageCount(ctx, user._id),
    ]);

    // Corporate sees every record; location staff only their community's residents.
    const leadIds = new Set(leads.map((l) => l._id));
    const inScope = (leadId: Id<"leads"> | undefined) => corporate || (!!leadId && leadIds.has(leadId));
    // Facility-wide records (no resident) belong to whichever community they were filed under
    const recordInScope = (r: { leadId?: Id<"leads">; locationId?: Id<"locations"> }) =>
      corporate || (r.leadId ? leadIds.has(r.leadId) : !r.locationId || r.locationId === locationId);

    // Occupancy and pipeline (lost leads are hidden, matching the pipeline page)
    const stageCounts = { ...EMPTY_STAGES };
    for (const l of leads) if (!l.lostAt) stageCounts[l.stage]++;
    const residents = leads.filter((l) => l.stage === "moved_in");
    const currentResidents = residents.length;
    const totalRooms = rooms.length;
    const occupancyRate = totalRooms > 0 ? Math.round((currentResidents / totalRooms) * 100) : 0;
    const activeLeads = stageCounts.inquiry + stageCounts.tour + stageCounts.application + stageCounts.approved;

    // Today's appointments
    const todayAppointments = todayAppointmentsRaw.filter((a) => a.status === "scheduled" && (!a.leadId || inScope(a.leadId)));
    const leadById = new Map(leads.map((l) => [l._id, l]));
    const appointmentsToday = await Promise.all(
      todayAppointments.slice(0, 8).map(async (a) => {
        const lead = a.leadId ? leadById.get(a.leadId) ?? (await ctx.db.get(a.leadId)) : null;
        return {
          id: a._id,
          title: a.title,
          type: a.type,
          startTime: a.startTime,
          leadName: lead ? `${lead.firstName} ${lead.lastName}` : null,
        };
      }),
    );
    const toursToday = todayAppointments.filter((a) => a.type === "tour").length;

    // Tasks (resident-linked tasks follow the resident; facility-wide tasks show everywhere)
    const scopedTasks = openTasks.filter((t) => !t.leadId || inScope(t.leadId));
    const activeTasks = scopedTasks.length;
    const overdueTasks = scopedTasks.filter((t) => t.dueDate && t.dueDate < todayStr).length;
    const urgentTasks = scopedTasks.filter((t) => t.priority === "urgent").length;

    // Work orders, newest first
    const openWOs = openWorkOrdersRaw.filter(recordInScope).sort((a, b) => b._creationTime - a._creationTime);
    const recentWorkOrders = openWOs.slice(0, 5).map((w) => ({
      id: w._id,
      description: w.description,
      priority: w.priority,
      orderType: w.orderType,
      residentName: w.residentName ?? null,
      status: w.status,
    }));

    // Incidents, newest first
    const openIncidentsList = openIncidentsRaw.filter(recordInScope).sort((a, b) => b._creationTime - a._creationTime);
    const recentIncidents = openIncidentsList.slice(0, 5).map((i) => ({
      id: i._id,
      residentName: i.residentName ?? null,
      incidentType: i.incidentType,
      severity: i.severity,
      incidentDate: i.incidentDate,
    }));

    // Med pass: scheduled doses for current residents, per window, skipping residents who are out
    const medPass = await medPassTallies(ctx, residents, localToday, tz, todayAdmins);

    const residentIds = new Set(residents.map((r) => r._id));
    const unreadFamilyMessages = await unreadFamilyMessageCount(ctx, user._id, (id) => inScope(id));

    return {
      currentResidents,
      totalRooms,
      occupancyRate,
      activeLeads,
      stageCounts,
      toursToday,
      appointmentsToday,
      overdueTasks,
      urgentTasks,
      activeTasks,
      openWorkOrders: openWOs.length,
      urgentWorkOrders: openWOs.filter((w) => w.priority === "urgent").length,
      recentWorkOrders,
      pendingDiningOrders: pendingDining.filter((o) => inScope(o.leadId)).length,
      unreadMessages,
      unreadFamilyMessages,
      recentIncidents,
      pendingDocSignatures: sentDocuments.filter((d) => residentIds.has(d.leadId)).length,
      medPass,
    };
  },
});

// Recent activity feed for dashboard
export const getRecentActivity = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ type: string; label: string; sub: string; ts: number; path: string }[]> => {
    const user = await getUser(ctx);
    if (!user) return [];
    const limit = args.limit ?? 10;
    // Pull extra so there's still enough left after location filtering
    const fetchLimit = user.role === "corporate" ? limit : limit * 4;

    const [recentLeadsRaw, recentOrdersRaw, recentWorkOrdersRaw, recentIncidentsRaw] = await Promise.all([
      user.role === "corporate"
        ? ctx.db.query("leads").order("desc").take(fetchLimit)
        : user.locationId
          ? ctx.db.query("leads").withIndex("by_location", (q) => q.eq("locationId", user.locationId)).order("desc").take(fetchLimit)
          : Promise.resolve([]),
      ctx.db.query("dining_orders").order("desc").take(fetchLimit),
      ctx.db.query("work_orders").order("desc").take(fetchLimit),
      ctx.db.query("incidents").order("desc").take(fetchLimit),
    ]);

    const recentLeads = recentLeadsRaw.slice(0, limit);
    // Broader set of accessible lead ids, for filtering the other feeds
    const accessibleLeadIds =
      user.role === "corporate"
        ? null // corporate can see any lead, no filtering needed
        : new Set(recentLeadsRaw.map((l) => l._id));

    const recentOrders = (accessibleLeadIds
      ? recentOrdersRaw.filter((o) => accessibleLeadIds.has(o.leadId))
      : recentOrdersRaw
    ).slice(0, limit);
    const recentWorkOrders = (accessibleLeadIds
      ? recentWorkOrdersRaw.filter((w) => !w.leadId || accessibleLeadIds.has(w.leadId))
      : recentWorkOrdersRaw
    ).slice(0, limit);
    const recentIncidents = (accessibleLeadIds
      ? recentIncidentsRaw.filter((i) => !i.leadId || accessibleLeadIds.has(i.leadId))
      : recentIncidentsRaw
    ).slice(0, limit);

    const items: { type: string; label: string; sub: string; ts: number; path: string }[] = [];

    for (const l of recentLeads) {
      items.push({
        type: "lead",
        label: `${l.firstName} ${l.lastName}`,
        sub: l.stage === "moved_in" ? "Moved in" : `Stage: ${l.stage}`,
        ts: l._creationTime,
        path: `/leads/${l._id}`,
      });
    }
    for (const o of recentOrders) {
      items.push({
        type: "dining",
        label: `Tray order — ${o.residentName}`,
        sub: `${o.meal} · ${o.entree}`,
        ts: o._creationTime,
        path: "/dining",
      });
    }
    for (const w of recentWorkOrders) {
      items.push({
        type: "work_order",
        label: `Work order: ${w.orderType}`,
        sub: w.residentName ?? w.description.slice(0, 50),
        ts: w._creationTime,
        path: "/work-orders",
      });
    }
    for (const i of recentIncidents) {
      items.push({
        type: "incident",
        label: `Incident: ${i.incidentType}`,
        sub: i.residentName ?? i.description.slice(0, 50),
        ts: i._creationTime,
        path: "/incidents",
      });
    }

    return items.sort((a, b) => b.ts - a.ts).slice(0, limit);
  },
});
