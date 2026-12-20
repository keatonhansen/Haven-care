import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const vRole = v.union(
  v.literal("corporate"),
  v.literal("admin"),
  v.literal("nurse"),
  v.literal("med_tech"),
  v.literal("caregiver"),
  v.literal("sales"),
);
export const vCapability = v.union(
  v.literal("resident.list"),
  v.literal("resident.open"),
  v.literal("resident.edit"),
  v.literal("emar.use"),
  v.literal("orders.manage"),
  v.literal("audit.view"),
  v.literal("mfa.reset"),
  v.literal("staff.manage"),
);
export const vAuditAction = v.union(
  v.literal("sign_in"),
  v.literal("sign_out"),
  v.literal("session_locked"),
  v.literal("session_ended"),
  v.literal("mfa_enrolled"),
  v.literal("mfa_reset"),
  v.literal("view"),
  v.literal("create"),
  v.literal("edit"),
  v.literal("print"),
  v.literal("reveal"),
  v.literal("break_glass"),
  v.literal("med_order"),
  v.literal("med_order_stop"),
  v.literal("allergy_override"),
  v.literal("med_admin"),
  v.literal("prn_follow_up"),
  v.literal("audit_export"),
  v.literal("permission_change"),
  v.literal("staff_invite"),
);

export default defineSchema({
  communities: defineTable({
    name: v.string(),
    timezone: v.string(), // IANA, e.g. America/Denver
  }),

  // App users. Convex Auth's createUser inserts a row with no role; an invite gives it one.
  users: defineTable({
    name: v.string(),
    role: v.optional(vRole),
    title: v.optional(v.string()), // e.g. "Executive Director"
    communityId: v.optional(v.id("communities")),
    actingAdministrator: v.optional(v.boolean()),
    active: v.boolean(),
  }).index("by_community", ["communityId"]),

  staffInvites: defineTable({
    codeHash: v.string(),
    name: v.string(),
    role: vRole,
    title: v.optional(v.string()),
    communityId: v.optional(v.id("communities")),
    createdBy: v.id("users"),
    expiresAt: v.number(),
    usedBy: v.optional(v.id("users")),
  }).index("by_code", ["codeHash"]),

  permissionOverrides: defineTable({
    userId: v.id("users"),
    capability: vCapability,
    granted: v.boolean(),
    setBy: v.id("users"),
    setAt: v.number(),
  }).index("by_user", ["userId"]),

  // ---- Security ----
  mfa: defineTable({
    userId: v.id("users"),
    secret: v.string(),
    confirmedAt: v.optional(v.number()),
    lastUsedStep: v.optional(v.number()),
  }).index("by_user", ["userId"]),

  pins: defineTable({
    userId: v.id("users"),
    hash: v.string(),
    salt: v.string(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  staffSessions: defineTable({
    userId: v.id("users"),
    startedAt: v.number(),
    lastActivityAt: v.number(),
    mfaVerifiedAt: v.optional(v.number()),
    lockedAt: v.optional(v.number()),
    pinFailures: v.number(),
    endedAt: v.optional(v.number()),
    endReason: v.optional(v.string()),
    clientInfo: v.optional(v.string()),
  }).index("by_user", ["userId"]),

  // Append-only. The only writer is lib/core.ts writeAudit (insert). See tests/appendOnly.test.ts.
  audit: defineTable({
    at: v.number(),
    userId: v.id("users"),
    userName: v.string(),
    userRole: v.optional(v.string()),
    action: vAuditAction,
    residentId: v.optional(v.id("residents")),
    residentName: v.optional(v.string()),
    detail: v.optional(v.string()),
    flagged: v.boolean(),
    sessionId: v.optional(v.id("staffSessions")),
    clientInfo: v.optional(v.string()),
    communityId: v.optional(v.id("communities")),
  })
    .index("by_at", ["at"])
    .index("by_user_and_at", ["userId", "at"])
    .index("by_resident_and_at", ["residentId", "at"])
    .index("by_action_and_at", ["action", "at"])
    .index("by_session_resident_action", ["sessionId", "residentId", "action"]),

  breakGlass: defineTable({
    userId: v.id("users"),
    residentId: v.id("residents"),
    sessionId: v.id("staffSessions"),
    reason: v.string(),
    grantedAt: v.number(),
    expiresAt: v.number(),
  }).index("by_user_and_resident", ["userId", "residentId"]),

  notifications: defineTable({
    userId: v.id("users"),
    kind: v.string(),
    text: v.string(),
    residentId: v.optional(v.id("residents")),
    at: v.number(),
    readAt: v.optional(v.number()),
  }).index("by_user_and_at", ["userId", "at"]),

  // ---- Residents ----
  residents: defineTable({
    communityId: v.id("communities"),
    firstName: v.string(),
    lastName: v.string(),
    preferredName: v.optional(v.string()),
    room: v.string(),
    status: v.union(v.literal("active"), v.literal("hospital"), v.literal("discharged")),
    dateOfBirth: v.string(), // YYYY-MM-DD (masked)
    ssn: v.optional(v.string()), // masked
    diagnoses: v.array(v.string()), // masked
    allergies: v.array(v.string()),
    nkda: v.boolean(), // no known drug allergies (not an allergy)
    codeStatus: v.union(v.literal("full_code"), v.literal("dnr")),
    physician: v.optional(v.string()),
    photoUrl: v.optional(v.string()),
    emergencyContacts: v.array(v.object({ name: v.string(), relation: v.string(), phone: v.string() })),
  })
    .index("by_community", ["communityId"])
    .index("by_community_and_room", ["communityId", "room"]),

  // ---- eMAR ----
  medOrders: defineTable({
    residentId: v.id("residents"),
    drug: v.string(),
    strength: v.string(),
    dose: v.string(),
    route: v.string(),
    prn: v.boolean(),
    times: v.array(v.string()), // "HH:MM" community local time; empty for PRN
    prnIndication: v.optional(v.string()),
    startDate: v.string(), // YYYY-MM-DD
    stopDate: v.optional(v.string()), // last day given, inclusive
    prescriber: v.string(),
    instructions: v.optional(v.string()),
    controlled: v.boolean(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    stoppedBy: v.optional(v.id("users")),
    stoppedAt: v.optional(v.number()),
    allergyOverrideReason: v.optional(v.string()),
  }).index("by_resident", ["residentId"]),

  medAdmins: defineTable({
    orderId: v.id("medOrders"),
    residentId: v.id("residents"),
    slot: v.optional(v.string()), // "YYYY-MM-DD HH:MM" for scheduled doses; absent for PRN
    status: v.union(v.literal("given"), v.literal("refused"), v.literal("held")),
    reason: v.optional(v.string()),
    at: v.number(),
    byUserId: v.id("users"),
    witnessUserId: v.optional(v.id("users")),
    prnReason: v.optional(v.string()),
    followUpNote: v.optional(v.string()),
    followUpAt: v.optional(v.number()),
  })
    .index("by_order_and_slot", ["orderId", "slot"])
    .index("by_resident_and_at", ["residentId", "at"]),
});
