import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel.d.ts";
import { getCurrentUser, resolveLocation } from "./locationScope.ts";
import { logAction } from "./auditLog.ts";
import {
  canEditMaintenance, fail, latestLoggableDay, requireLocation, requireMaintenanceEditor, requireUser,
} from "./maintenanceAccess.ts";
import { MAX_PROVIDERS, validateProvider, validateVisit } from "./pestControlLogic.ts";
import { isFeatureOn, requireFeature } from "./featureGuard.ts";

const FEATURE = "pest_control";

const PAGE_SIZE = 50;
const NO_ACCESS = "Only maintenance staff and administrators can manage pest control providers";

const providerFields = {
  kind: v.union(v.literal("contractor"), v.literal("employee")),
  name: v.string(),
  company: v.optional(v.string()),
  licenseNumber: v.string(),
  licenseExpires: v.string(),
  phone: v.optional(v.string()),
};

const visitFields = {
  serviceDate: v.string(),
  providerId: v.optional(v.id("pest_providers")),
  areas: v.array(v.string()),
  pests: v.array(v.string()),
  activity: v.union(v.literal("none"), v.literal("low"), v.literal("moderate"), v.literal("high")),
  findings: v.optional(v.string()),
  treatment: v.optional(v.string()),
  followUp: v.optional(v.string()),
};

const clean = (s: string | undefined) => s?.trim() || undefined;

/** Providers, recent visits and whether the user can manage providers. */
export const overview = query({
  args: { locationId: v.optional(v.id("locations")) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return { locationId: null, providers: [], canEdit: false };
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return { locationId: null, providers: [], canEdit: false };
    const providers = await ctx.db
      .query("pest_providers")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true))
      .take(MAX_PROVIDERS);
    return { locationId, providers, canEdit: canEditMaintenance(user) };
  },
});

export const listVisits = query({
  args: { locationId: v.optional(v.id("locations")), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const locationId = await resolveLocation(ctx, user, args.locationId);
    if (!locationId) return [];
    if (!(await isFeatureOn(ctx, locationId, FEATURE))) return [];
    const limit = Math.min(Math.max(1, Math.floor(args.limit ?? PAGE_SIZE)), 200);
    const visits = await ctx.db
      .query("pest_visits")
      .withIndex("by_location_and_date", (q) => q.eq("locationId", locationId))
      .order("desc")
      .take(limit);
    const editor = canEditMaintenance(user);
    return visits.map((vis) => ({ ...vis, canDelete: editor || vis.loggedById === user._id }));
  },
});

export const saveProvider = mutation({
  args: { locationId: v.optional(v.id("locations")), id: v.optional(v.id("pest_providers")), ...providerFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireMaintenanceEditor(user, NO_ACCESS);
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const err = validateProvider(args);
    if (err) fail("BAD_REQUEST", err);
    const fields = {
      kind: args.kind, name: args.name.trim(), company: clean(args.company), licenseNumber: args.licenseNumber.trim(),
      licenseExpires: args.licenseExpires, phone: clean(args.phone),
    };
    if (args.id) {
      const existing = await ctx.db.get("pest_providers", args.id);
      if (!existing || existing.locationId !== locationId) return fail("NOT_FOUND", "Provider not found");
      await ctx.db.patch("pest_providers", args.id, fields);
      await logAction(ctx, {
        action: "update", resourceType: "pest_provider", resourceId: args.id, resourceLabel: fields.name,
        before: { licenseNumber: existing.licenseNumber, licenseExpires: existing.licenseExpires },
        after: { licenseNumber: fields.licenseNumber, licenseExpires: fields.licenseExpires },
        description: `Updated pest control provider ${fields.name}`,
      });
      return args.id;
    }
    const current = await ctx.db
      .query("pest_providers")
      .withIndex("by_location_and_active", (q) => q.eq("locationId", locationId).eq("active", true))
      .take(MAX_PROVIDERS);
    if (current.length >= MAX_PROVIDERS) fail("BAD_REQUEST", `You can list up to ${MAX_PROVIDERS} providers`);
    const id = await ctx.db.insert("pest_providers", { locationId, ...fields, active: true });
    await logAction(ctx, { action: "create", resourceType: "pest_provider", resourceId: id, resourceLabel: fields.name, description: `Added pest control provider ${fields.name}` });
    return id;
  },
});

/** Providers are archived, not deleted, so past visits keep their record. */
export const removeProvider = mutation({
  args: { id: v.id("pest_providers") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireMaintenanceEditor(user, NO_ACCESS);
    const provider = await ctx.db.get("pest_providers", args.id);
    if (!provider) return fail("NOT_FOUND", "Provider not found");
    await requireLocation(ctx, user, provider.locationId);
    await requireFeature(ctx, provider.locationId, FEATURE);
    await ctx.db.patch("pest_providers", args.id, { active: false });
    await logAction(ctx, { action: "delete", resourceType: "pest_provider", resourceId: args.id, resourceLabel: provider.name, description: `Removed pest control provider ${provider.name}` });
    return null;
  },
});

export const logVisit = mutation({
  args: { locationId: v.optional(v.id("locations")), ...visitFields },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const locationId = await requireLocation(ctx, user, args.locationId);
    await requireFeature(ctx, locationId, FEATURE);
    const err = validateVisit(args, latestLoggableDay());
    if (err) fail("BAD_REQUEST", err);
    let provider: Doc<"pest_providers"> | null = null;
    if (args.providerId) {
      provider = await ctx.db.get("pest_providers", args.providerId);
      if (!provider || provider.locationId !== locationId || !provider.active) return fail("NOT_FOUND", "Pick a provider from the list");
    }
    const providerName = provider ? (provider.company ? `${provider.company} (${provider.name})` : provider.name) : "Staff inspection";
    return await ctx.db.insert("pest_visits", {
      locationId, serviceDate: args.serviceDate, providerId: provider?._id, providerName,
      areas: [...new Set(args.areas)], pests: args.activity === "none" ? [] : [...new Set(args.pests)], activity: args.activity,
      findings: clean(args.findings), treatment: clean(args.treatment), followUp: clean(args.followUp),
      loggedById: user._id, loggedByName: user.name ?? "Staff",
    });
  },
});

export const deleteVisit = mutation({
  args: { id: v.id("pest_visits") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const visit = await ctx.db.get("pest_visits", args.id);
    if (!visit) return fail("NOT_FOUND", "Visit not found");
    await requireLocation(ctx, user, visit.locationId);
    await requireFeature(ctx, visit.locationId, FEATURE);
    if (visit.loggedById !== user._id && !canEditMaintenance(user)) fail("FORBIDDEN", "Only the person who logged it or an administrator can remove it");
    await ctx.db.delete("pest_visits", args.id);
    await logAction(ctx, {
      action: "delete", resourceType: "pest_visit", resourceId: args.id, resourceLabel: visit.providerName,
      before: { serviceDate: visit.serviceDate, areas: visit.areas, activity: visit.activity },
      description: `Removed pest control visit from ${visit.serviceDate}`,
    });
    return null;
  },
});
