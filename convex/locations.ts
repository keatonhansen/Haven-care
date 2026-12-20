import { stableToken } from "./authIdentity";
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { opsMutation as mutation, opsQuery as query } from "./residentServer";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { LOCATION_SLUGS, DEFAULT_LOCATION_SLUG } from "./schema.ts";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", stableToken(identity)))
    .unique();
}

const LOCATION_DISPLAY_NAMES: Record<string, string> = {
  lehi: "Lehi",
  layton: "Layton",
  murray: "Murray",
  ken_caryl: "Ken Caryl",
  st_george: "St. George",
  gilbert: "Gilbert",
};

// ── Queries ───────────────────────────────────────────────────────────────────

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
    if (!user) return [];
    return await ctx.db.query("locations").collect();
  },
});

// ── Mutations ─────────────────────────────────────────────────────────────────

export const create = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "corporate" && user.role !== "admin") {
      throw new ConvexError({ message: "Only corporate or admin can manage locations", code: "FORBIDDEN" });
    }
    const existing = await ctx.db
      .query("locations")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (existing) throw new ConvexError({ message: "A location with this slug already exists", code: "CONFLICT" });
    return await ctx.db.insert("locations", { ...args, isActive: true });
  },
});

export const update = mutation({
  args: {
    id: v.id("locations"),
    name: v.optional(v.string()),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    facilityType: v.optional(v.union(v.literal("type_i"), v.literal("type_ii"))),
    hasSecureUnit: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "corporate" && user.role !== "admin") {
      throw new ConvexError({ message: "Only corporate or admin can manage locations", code: "FORBIDDEN" });
    }
    const { id, ...rest } = args;
    await ctx.db.patch(id, rest);
  },
});

// Seeds the 6 known locations if they don't already exist, and backfills every
// existing user/lead without a locationId to the default location.
export const seedAndBackfill = mutation({
  args: {},
  handler: async (ctx): Promise<{
    created: number;
    backfilledUsers: number;
    backfilledLeads: number;
    backfilledIncidents: number;
    backfilledWorkOrders: number;
  }> => {
    const user = await getUser(ctx);
    if (!user) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (user.role !== "corporate" && user.role !== "admin") {
      throw new ConvexError({ message: "Only corporate or admin can manage locations", code: "FORBIDDEN" });
    }

    let created = 0;
    const slugToId = new Map<string, string>();
    for (const slug of LOCATION_SLUGS) {
      const existing = await ctx.db
        .query("locations")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (existing) {
        slugToId.set(slug, existing._id);
        continue;
      }
      const id = await ctx.db.insert("locations", {
        name: LOCATION_DISPLAY_NAMES[slug] ?? slug,
        slug,
        isActive: true,
      });
      slugToId.set(slug, id);
      created++;
    }

    const defaultLocationId = slugToId.get(DEFAULT_LOCATION_SLUG);
    if (!defaultLocationId) {
      throw new ConvexError({ message: "Default location missing after seed", code: "NOT_FOUND" });
    }

    let backfilledUsers = 0;
    const users = await ctx.db.query("users").take(2000);
    for (const u of users) {
      if (!u.locationId && u.role !== "corporate") {
        await ctx.db.patch(u._id, { locationId: defaultLocationId as never });
        backfilledUsers++;
      }
    }

    let backfilledLeads = 0;
    const leads = await ctx.db.query("leads").take(2000);
    for (const l of leads) {
      if (!l.locationId) {
        await ctx.db.patch(l._id, { locationId: defaultLocationId as never });
        backfilledLeads++;
      }
    }

    // Facility-wide incidents/work orders (no leadId) also need a location. Ones linked
    // to a lead inherit that lead's location, resolved lazily by the incidents/workOrders
    // modules, so only unlinked legacy rows need a direct backfill here.
    let backfilledIncidents = 0;
    const incidents = await ctx.db.query("incidents").take(2000);
    for (const i of incidents) {
      if (!i.locationId) {
        const locationId = i.leadId ? (await ctx.db.get(i.leadId))?.locationId ?? defaultLocationId : defaultLocationId;
        await ctx.db.patch(i._id, { locationId: locationId as never });
        backfilledIncidents++;
      }
    }

    let backfilledWorkOrders = 0;
    const workOrders = await ctx.db.query("work_orders").take(2000);
    for (const w of workOrders) {
      if (!w.locationId) {
        const locationId = w.leadId ? (await ctx.db.get(w.leadId))?.locationId ?? defaultLocationId : defaultLocationId;
        await ctx.db.patch(w._id, { locationId: locationId as never });
        backfilledWorkOrders++;
      }
    }

    return { created, backfilledUsers, backfilledLeads, backfilledIncidents, backfilledWorkOrders };
  },
});

// Internal helper other mutations can use to backfill a single new lead created without a location
export const getDefaultLocationId = internalMutation({
  args: {},
  handler: async (ctx) => {
    const loc = await ctx.db
      .query("locations")
      .withIndex("by_slug", (q) => q.eq("slug", DEFAULT_LOCATION_SLUG))
      .unique();
    return loc?._id ?? null;
  },
});

export const assignUserLocation = mutation({
  args: {
    userId: v.id("users"),
    locationId: v.optional(v.id("locations")),
  },
  handler: async (ctx, args) => {
    const caller = await getUser(ctx);
    if (!caller) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (caller.role !== "corporate" && caller.role !== "admin") {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }
    await ctx.db.patch(args.userId, { locationId: args.locationId });
  },
});

export const assignLeadLocation = mutation({
  args: {
    leadId: v.id("leads"),
    locationId: v.id("locations"),
  },
  handler: async (ctx, args) => {
    const caller = await getUser(ctx);
    if (!caller) throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });
    if (caller.role !== "corporate" && caller.role !== "admin") {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }
    await ctx.db.patch(args.leadId, { locationId: args.locationId });
  },
});
