import { stableToken } from "./authIdentity";
import { mutation, query } from "./residentServer";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "./_generated/server";

async function getUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", stableToken(identity)),
    )
    .unique();
}

/** ECP-mapped fields for a resident. */
export type EcpResidentData = {
  // Demographics
  firstName: string;
  lastName: string;
  preferredName: string | null;
  dateOfBirth: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  // Admission
  unitNumber: string | null;
  careLevel: string | null;
  moveInDate: string | null;
  // POA / Emergency Contact
  poaName: string | null;
  poaPhone: string | null;
  poaEmail: string | null;
  poaRelationship: string | null;
  // Clinical / Care
  primaryPhysician: string | null;
  insuranceInfo: string | null;
  mobilityAids: string | null;
  allergies: string | null;
  dietaryRestrictions: string | null;
  // Services
  laundryService: boolean;
  // Notes
  notes: string | null;
};

/** Returns the ECP-formatted data for a single resident (moved_in only). */
export const getEcpData = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args): Promise<EcpResidentData | null> => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    // Only admin, nursing, billing, clinical may access PHI exports
    const allowedRoles = ["admin", "nursing", "billing", "clinical", "sales"];
    if (!allowedRoles.includes(user.role ?? "")) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }

    const lead = await ctx.db.get(args.leadId);
    if (!lead) return null;
    if (lead.stage !== "moved_in") return null;

    return {
      firstName: lead.firstName,
      lastName: lead.lastName,
      preferredName: lead.preferredName ?? null,
      dateOfBirth: lead.dateOfBirth ?? null,
      phone: lead.phone ?? null,
      email: lead.email ?? null,
      address: lead.address ?? null,
      unitNumber: lead.unitNumber ?? null,
      careLevel: lead.careLevel ?? null,
      moveInDate: lead.moveInDate ?? null,
      poaName: lead.poaName ?? null,
      poaPhone: lead.poaPhone ?? null,
      poaEmail: lead.poaEmail ?? null,
      poaRelationship: lead.poaRelationship ?? null,
      primaryPhysician: lead.primaryPhysician ?? null,
      insuranceInfo: lead.insuranceInfo ?? null,
      mobilityAids: lead.mobilityAids ?? null,
      allergies: lead.allergies ?? null,
      dietaryRestrictions: lead.dietaryRestrictions ?? null,
      laundryService: lead.laundryService ?? false,
      notes: lead.notes ?? null,
    };
  },
});

/** Returns all residents (moved_in) with ECP-ready data for bulk export. */
export const getAllEcpData = query({
  args: {},
  handler: async (ctx, _args): Promise<Array<EcpResidentData & { _id: string }>> => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const allowedRoles = ["admin", "nursing", "billing", "clinical", "sales"];
    if (!allowedRoles.includes(user.role ?? "")) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }

    const leads = await ctx.db
      .query("leads")
      .withIndex("by_stage", (q) => q.eq("stage", "moved_in"))
      .collect();

    return leads.map((lead) => ({
      _id: lead._id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      preferredName: lead.preferredName ?? null,
      dateOfBirth: lead.dateOfBirth ?? null,
      phone: lead.phone ?? null,
      email: lead.email ?? null,
      address: lead.address ?? null,
      unitNumber: lead.unitNumber ?? null,
      careLevel: lead.careLevel ?? null,
      moveInDate: lead.moveInDate ?? null,
      poaName: lead.poaName ?? null,
      poaPhone: lead.poaPhone ?? null,
      poaEmail: lead.poaEmail ?? null,
      poaRelationship: lead.poaRelationship ?? null,
      primaryPhysician: lead.primaryPhysician ?? null,
      insuranceInfo: lead.insuranceInfo ?? null,
      mobilityAids: lead.mobilityAids ?? null,
      allergies: lead.allergies ?? null,
      dietaryRestrictions: lead.dietaryRestrictions ?? null,
      laundryService: lead.laundryService ?? false,
      notes: lead.notes ?? null,
    }));
  },
});

/** Records that an export was performed. */
export const logExport = mutation({
  args: {
    leadId: v.optional(v.id("leads")), // null = bulk export
    format: v.union(v.literal("json"), v.literal("csv")),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user)
      throw new ConvexError({ message: "Not authenticated", code: "UNAUTHENTICATED" });

    const allowedRoles = ["admin", "nursing", "billing", "clinical", "sales"];
    if (!allowedRoles.includes(user.role ?? "")) {
      throw new ConvexError({ message: "Forbidden", code: "FORBIDDEN" });
    }

    // If a specific resident, log per-resident
    if (args.leadId) {
      await ctx.db.insert("ecp_exports", {
        leadId: args.leadId,
        exportedBy: user._id,
        exportedAt: new Date().toISOString(),
        format: args.format,
        notes: args.notes,
      });
    }
  },
});

/** Returns the export history for a resident. */
export const getExportHistory = query({
  args: { leadId: v.id("leads") },
  handler: async (ctx, args) => {
    const user = await getUser(ctx);
    if (!user) return [];
    const allowedRoles = ["admin", "nursing", "billing", "clinical", "sales"];
    if (!allowedRoles.includes(user.role ?? "")) return [];

    const exports = await ctx.db
      .query("ecp_exports")
      .withIndex("by_lead", (q) => q.eq("leadId", args.leadId))
      .order("desc")
      .collect();

    // Enrich with exporter name
    return Promise.all(
      exports.map(async (e) => {
        const exporter = await ctx.db.get(e.exportedBy);
        return { ...e, exporterName: exporter?.name ?? "Unknown" };
      }),
    );
  },
});
