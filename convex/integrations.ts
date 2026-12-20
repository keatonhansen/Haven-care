import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { fail } from "./maintenanceAccess.ts";
import { logAction } from "./auditLog.ts";
import { can, requireLevel } from "./permissionGuard.ts";
import {
  SYSTEMS, apiAccessValidator, cleanDetails, describeChanges, nextStep, statusOf, systemDef, systemValidator,
  type IntegrationDetails, type IntegrationState, type SystemKey,
} from "./integrationsLogic.ts";

const LOG_SIZE = 30;

const rowFor = (ctx: QueryCtx, locationId: Id<"locations">, system: SystemKey) =>
  ctx.db
    .query("integrations")
    .withIndex("by_location_and_system", (q) => q.eq("locationId", locationId).eq("system", system))
    .first();

const toState = (row: Doc<"integrations"> | null): IntegrationState | null =>
  row
    ? {
        vendorName: row.vendorName, contactName: row.contactName, contactEmail: row.contactEmail, apiAccess: row.apiAccess,
        baaSigned: row.baaSigned, notes: row.notes, enabled: row.enabled, lastSyncAt: row.lastSyncAt, lastError: row.lastError,
      }
    : null;

/** Every outside system for one community, with its status, next step and the recent sync log. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || !(await can(ctx, user, "integrations", "view"))) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return null;
    const [location, rows, events, canManage] = await Promise.all([
      ctx.db.get("locations", locationId),
      Promise.all(SYSTEMS.map((s) => rowFor(ctx, locationId, s.key))),
      ctx.db
        .query("integration_events")
        .withIndex("by_location_and_at", (q) => q.eq("locationId", locationId))
        .order("desc")
        .take(LOG_SIZE),
      can(ctx, user, "integrations", "manage"),
    ]);
    return {
      locationId,
      locationName: location?.name ?? "Community",
      canManage,
      systems: SYSTEMS.map((s, i) => {
        const state = toState(rows[i]);
        return {
          key: s.key,
          label: s.label,
          description: s.description,
          examples: s.examples,
          sends: s.sends,
          needsBaa: s.needsBaa,
          state,
          status: statusOf(s.key, state),
          nextStep: nextStep(s.key, state),
          updatedAt: rows[i]?.updatedAt ?? null,
          updatedByName: rows[i]?.updatedByName ?? null,
        };
      }),
      events: events.map((e) => ({ _id: e._id, system: e.system, kind: e.kind, message: e.message, at: e.at, byName: e.byName ?? null })),
    };
  },
});

async function manager(ctx: MutationCtx, requested: Id<"locations"> | undefined) {
  const user = await getCurrentUser(ctx);
  if (!user) return fail("UNAUTHENTICATED", "Please sign in");
  await requireLevel(ctx, user, "integrations", "manage", "You don't have permission to change software connections");
  const locationId = await resolveLocation(ctx, user, requested);
  if (!locationId) return fail("FORBIDDEN", "You don't have access to that community");
  return { user, locationId, byName: user.name ?? user.email ?? "Staff" };
}

async function record(
  ctx: MutationCtx,
  p: { locationId: Id<"locations">; system: SystemKey; message: string; byName: string; before?: Record<string, unknown>; after?: Record<string, unknown> },
) {
  const at = new Date().toISOString();
  await ctx.db.insert("integration_events", { locationId: p.locationId, system: p.system, kind: "setup", message: p.message, at, byName: p.byName });
  const where = (await ctx.db.get("locations", p.locationId))?.name ?? "community";
  await logAction(ctx, {
    action: "update",
    resourceType: "integration",
    resourceId: `${p.locationId}:${p.system}`,
    resourceLabel: `${systemDef(p.system).label} connection`,
    before: p.before,
    after: p.after,
    description: `${systemDef(p.system).label} at ${where}: ${p.message}`,
  });
}

/** Save which software a community uses and how far setup has got. */
export const save = mutation({
  args: {
    locationId: v.optional(v.id("locations")),
    system: systemValidator,
    details: v.object({
      vendorName: v.optional(v.string()),
      contactName: v.optional(v.string()),
      contactEmail: v.optional(v.string()),
      apiAccess: apiAccessValidator,
      baaSigned: v.boolean(),
      notes: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    const { locationId, byName } = await manager(ctx, args.locationId);
    const cleaned = cleanDetails(args.details);
    if (!cleaned.ok) return fail("BAD_REQUEST", cleaned.message);
    const details = cleaned.value;

    const existing = await rowFor(ctx, locationId, args.system);
    const before: IntegrationDetails | null = existing
      ? { vendorName: existing.vendorName, contactName: existing.contactName, contactEmail: existing.contactEmail, apiAccess: existing.apiAccess, baaSigned: existing.baaSigned, notes: existing.notes }
      : null;
    const changes = describeChanges(before, details);
    if (changes.length === 0) return null;

    const updatedAt = new Date().toISOString();
    // A cleared name turns the connection off so nothing runs against unknown software
    const enabled = details.vendorName ? (existing?.enabled ?? true) : false;
    const fields = { ...details, enabled, updatedAt, updatedByName: byName };
    // patch removes fields set to undefined, so cleared values really clear
    if (existing) await ctx.db.patch("integrations", existing._id, fields);
    else await ctx.db.insert("integrations", { locationId, system: args.system, ...fields });

    await record(ctx, {
      locationId, system: args.system, byName, message: changes.join("; "),
      before: before ?? undefined, after: { ...details },
    });
    return null;
  },
});

/** Pause or resume a connection. Paused connections won't send or receive anything. */
export const setEnabled = mutation({
  args: { locationId: v.optional(v.id("locations")), system: systemValidator, enabled: v.boolean() },
  handler: async (ctx, args) => {
    const { locationId, byName } = await manager(ctx, args.locationId);
    const existing = await rowFor(ctx, locationId, args.system);
    if (!existing?.vendorName) return fail("BAD_REQUEST", "Enter the software name before turning this on");
    if (existing.enabled === args.enabled) return null;
    await ctx.db.patch("integrations", existing._id, { enabled: args.enabled, updatedAt: new Date().toISOString(), updatedByName: byName });
    await record(ctx, {
      locationId, system: args.system, byName,
      message: args.enabled ? "Turned on" : "Turned off",
      before: { enabled: existing.enabled }, after: { enabled: args.enabled },
    });
    return null;
  },
});
