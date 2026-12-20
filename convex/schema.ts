import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { extractionValidator } from "./chartImportLogic";
import { chargeCategoryValidator, rateGroupValidator, suggestionSourceValidator } from "./chargeLogic";
import { incidentTypeValidator } from "./incidentTypes";
import {
  sectionKeyValidator as lifeStorySectionKeyValidator,
  sectionsValidator as lifeStorySectionsValidator,
} from "./lifeStoryLogic";
import { codeStatusValidator, formKindValidator, storedDirectiveValidator } from "./codeStatusLogic";
import { componentValidator as labComponentValidator, labStatusValidator } from "./labsLogic";
import { appointmentTypeValidator } from "./outsideVisitLogic";
import { reasonValidator as callReasonValidator, sourceValidator as callSourceValidator } from "./callLightLogic";
import { complianceCadenceValidator, complianceLinkValidator } from "./complianceChecklistValidators";
import {
  infectionPersonTypeValidator, infectionStatusValidator, infectionTypeValidator, isolationTypeValidator,
} from "./infectionControlValidators";
import { leaveKindValidator, leaveStatusValidator } from "./residentLeavesValidators";
import { assistanceValidator } from "./evacuationLogic";
import { valueValidator as shoutoutValueValidator } from "./shoutoutsLogic";
import { featureValidator } from "./featuresLogic";
import { appliesToValidator as autoLockAppliesToValidator } from "./autoLockLogic";
import {
  apiAccessValidator as integrationApiAccessValidator, eventKindValidator as integrationEventKindValidator,
  systemValidator as integrationSystemValidator,
} from "./integrationsLogic";
import { exportFormatValidator as billingExportFormatValidator } from "./billingExportLogic";
import {
  areaValidator as permissionAreaValidator, levelValidator as permissionLevelValidator, roleValidator as permissionRoleValidator,
} from "./permissionsLogic";
import { suggestionValidator } from "./scanInboxLogic";
import { trainingReadValidator } from "./trainingScanLogic";
import { tbResultValidator, vaccineKindValidator, vaccineReadValidator } from "./residentVaccineLogic";
import { resultStatusValidator as walkResultStatusValidator, walkerValidator } from "./walkthroughLogic";
import { assetCategoryValidator, assetStatusValidator, eventKindValidator as assetEventKindValidator } from "./assetLogic";
import { kitchenTypeValidator, resultValidator as kitchenResultValidator } from "./kitchenInspectionLogic";
import {
  methodValidator as medDestructionMethodValidator, reasonValidator as medDestructionReasonValidator, wasteKindValidator,
} from "./medWasteLogic";
import { sectionValidator as callSectionValidator } from "./callListLogic";
import { kindValidator as policyKindValidator } from "./policyLogic";
import { dacsStatusValidator, tbMethodValidator, tbResultValidator as staffTbResultValidator } from "./staffReadinessLogic";

export const PIPELINE_STAGES = [
  "inquiry",
  "tour",
  "application",
  "approved",
  "moved_in",
  "moved_out",
] as const;

export const USER_ROLES = [
  "corporate",
  "admin",
  "sales",
  "nursing",
  "billing",
  "maintenance",
  "front_desk",
  "cna",
  "med_tech",
  "dining",
  "housekeeper",
  "driver",
  "activities",
  "clinical",
  "marketing",
  "scheduling",
] as const;

// The default location existing data is backfilled to
export const DEFAULT_LOCATION_SLUG = "st_george";

export const LOCATION_SLUGS = [
  "lehi",
  "layton",
  "murray",
  "ken_caryl",
  "st_george",
  "gilbert",
] as const;

export const LEAD_SOURCES = [
  "website",
  "referral",
  "walk_in",
  "phone",
  "social_media",
  "hospital",
  "other",
] as const;

export default defineSchema({
  // Convex Auth's own tables (sessions, accounts, codes). Its users table is Haven's users table.
  authSessions: authTables.authSessions,
  authAccounts: authTables.authAccounts,
  authRefreshTokens: authTables.authRefreshTokens,
  authVerificationCodes: authTables.authVerificationCodes,
  authVerifiers: authTables.authVerifiers,
  authRateLimits: authTables.authRateLimits,

  // Push notification identity mapping (device secret -> user's visitorId)
  pushIdentities: defineTable({
    secret: v.string(),
    visitorId: v.string(),
  })
    .index("by_secret", ["secret"])
    .index("by_visitorId", ["visitorId"]),

  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    role: v.optional(
      v.union(
        v.literal("corporate"),
        v.literal("admin"),
        v.literal("sales"),
        v.literal("nursing"),
        v.literal("billing"),
        v.literal("maintenance"),
        v.literal("front_desk"),
        v.literal("cna"),
        v.literal("med_tech"),
        v.literal("dining"),
        v.literal("housekeeper"),
        v.literal("driver"),
        v.literal("activities"),
        v.literal("clinical"),
        v.literal("marketing"),
        v.literal("scheduling"),
      ),
    ),
    // Location staff are scoped to. Corporate users leave this unset (they see all locations)
    locationId: v.optional(v.id("locations")),
    // Corporate only: the community every page opens on (unset = all communities)
    homeLocationId: v.optional(v.id("locations")),
    // Staff directory fields
    phone: v.optional(v.string()),
    title: v.optional(v.string()),          // job title e.g. "Director of Nursing"
    department: v.optional(v.string()),     // e.g. "Nursing", "Administration"
    hireDate: v.optional(v.string()),       // ISO date string
    notes: v.optional(v.string()),          // admin-only notes
    isActive: v.optional(v.boolean()),      // false = deactivated
    // R432-270-20: separation details kept with the personnel file for 4 years
    terminationDate: v.optional(v.string()),   // YYYY-MM-DD last day worked
    terminationReason: v.optional(v.string()),
    // HR self-service fields (added in milestone-45)
    emergencyContactName: v.optional(v.string()),
    emergencyContactPhone: v.optional(v.string()),
    emergencyContactRelationship: v.optional(v.string()),
    certifications: v.optional(v.string()),   // comma-separated list
    bio: v.optional(v.string()),              // short bio / about
    // Written by Convex Auth when that sign-in is used
    image: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
  }).index("by_token", ["tokenIdentifier"])
    .index("by_location", ["locationId"])
    .index("email", ["email"])
    .index("phone", ["phone"]),

  // Questions and tour requests sent through the public website form
  web_inquiries: defineTable({
    locationId: v.id("locations"),
    kind: v.union(v.literal("question"), v.literal("tour")),
    email: v.string(),          // lowercased, for repeat-submission limits
    leadId: v.id("leads"),
    appointmentId: v.optional(v.id("appointments")),
    createdAt: v.string(),      // ISO 8601 UTC
  })
    .index("by_email_and_created", ["email", "createdAt"])
    .index("by_location_and_created", ["locationId", "createdAt"]),

  // Finished apartment turnovers (move-out to ready), for occupancy trends
  turnover_log: defineTable({
    roomId: v.id("rooms"),
    locationId: v.id("locations"),
    startedOn: v.string(), // YYYY-MM-DD
    endedOn: v.string(),   // YYYY-MM-DD
  }).index("by_location_and_ended", ["locationId", "endedOn"]),

  // Make-ready checklist for one turnover of an apartment (keyed by the turnover's start day)
  turnover_checklists: defineTable({
    roomId: v.id("rooms"),
    locationId: v.id("locations"),
    turnoverSince: v.string(), // YYYY-MM-DD, matches rooms.turnoverSince
    roomNumber: v.string(),    // kept for the record if the apartment is renamed
    steps: v.record(v.string(), v.object({
      on: v.string(),          // ISO 8601 UTC
      by: v.string(),
      byId: v.id("users"),
      tempF: v.optional(v.number()),
      note: v.optional(v.string()),
    })),
  }).index("by_room_and_since", ["roomId", "turnoverSince"]),

  // Residents queued for permanent removal (data cleanup). The row goes away once everything is deleted.
  resident_removals: defineTable({
    leadId: v.id("leads"),
    requestedAt: v.string(),
    requestedBy: v.id("users"),
  }).index("by_lead", ["leadId"]),

  locations: defineTable({
    name: v.string(),           // e.g. "St. George"
    slug: v.string(),           // e.g. "st_george"
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    isActive: v.optional(v.boolean()), // false = archived
    // Drives shift coverage rules; unset is treated as Type II
    facilityType: v.optional(v.union(v.literal("type_i"), v.literal("type_ii"))),
    hasSecureUnit: v.optional(v.boolean()),
  }).index("by_slug", ["slug"]),

  // Marketing/outreach campaigns leads can be attributed to (e.g. "Fall Open House",
  // "Google Ads - March"), so marketing can see which efforts drive lead volume and move-ins.
  campaigns: defineTable({
    name: v.string(),
    channel: v.union(
      v.literal("event"),
      v.literal("digital_ad"),
      v.literal("print"),
      v.literal("direct_mail"),
      v.literal("referral_program"),
      v.literal("community_outreach"),
      v.literal("other"),
    ),
    startDate: v.optional(v.string()), // ISO date
    endDate: v.optional(v.string()),   // ISO date
    budget: v.optional(v.number()),    // dollars spent, for cost-per-lead reporting
    notes: v.optional(v.string()),
    isActive: v.optional(v.boolean()), // false = archived, hidden from new-lead picker
    locationId: v.optional(v.id("locations")), // undefined = corporate/multi-location campaign
    createdBy: v.id("users"),
  })
    .index("by_active", ["isActive"])
    .index("by_location", ["locationId"]),

  // Monthly marketing spend per lead source, used for cost-per-lead / cost-per-move-in
  // reporting by source (campaign budgets cover campaign-level cost separately).
  marketing_spend: defineTable({
    source: v.union(
      v.literal("website"),
      v.literal("referral"),
      v.literal("walk_in"),
      v.literal("phone"),
      v.literal("social_media"),
      v.literal("hospital"),
      v.literal("other"),
    ),
    month: v.string(), // YYYY-MM
    amount: v.number(), // dollars
    note: v.optional(v.string()),
    locationId: v.optional(v.id("locations")), // undefined = corporate-wide spend
    createdBy: v.id("users"),
  })
    .index("by_location_and_month", ["locationId", "month"])
    .index("by_month", ["month"]),

  leads: defineTable({
    // Prospect/Resident info
    firstName: v.string(),
    lastName: v.string(),
    dateOfBirth: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),

    // POA / Emergency Contact
    poaName: v.optional(v.string()),
    poaPhone: v.optional(v.string()),
    poaEmail: v.optional(v.string()),
    poaRelationship: v.optional(v.string()),

    // Pipeline
    stage: v.union(
      v.literal("inquiry"),
      v.literal("tour"),
      v.literal("application"),
      v.literal("approved"),
      v.literal("moved_in"),
      v.literal("moved_out"),
    ),
    source: v.optional(
      v.union(
        v.literal("website"),
        v.literal("referral"),
        v.literal("walk_in"),
        v.literal("phone"),
        v.literal("social_media"),
        v.literal("hospital"),
        v.literal("other"),
      ),
    ),
    assignedTo: v.optional(v.id("users")),

    // Unit/Care info
    unitNumber: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    moveInDate: v.optional(v.string()),
    moveOutDate: v.optional(v.string()),
    // Utah medication assistance level; governs how the eMAR charts doses
    medAssistanceLevel: v.optional(v.union(v.literal("self_administer"), v.literal("self_direct"), v.literal("family"), v.literal("total_assist"))),
    familyWaiverOnFile: v.optional(v.boolean()),

    // Notes
    notes: v.optional(v.string()),

    // Profile photo
    photoStorageId: v.optional(v.id("_storage")),

    // Medical history (structured)
    diagnoses: v.optional(v.string()),          // comma-separated or free text
    medications: v.optional(v.string()),        // list of current medications
    advanceDirective: v.optional(
      v.union(
        v.literal("full_code"),
        v.literal("dnr"),
        v.literal("dni"),
        v.literal("dnr_dni"),
        v.literal("comfort_care"),
        v.literal("unknown"),
      ),
    ),
    advanceDirectiveNotes: v.optional(v.string()),
    // Code status review cycle (YYYY-MM-DD calendar days)
    codeStatusReviewedOn: v.optional(v.string()),
    codeStatusNextReview: v.optional(v.string()),
    hospitalPreference: v.optional(v.string()), // preferred hospital
    homeHealthAgency: v.optional(v.string()),   // agency name and phone
    hospiceAgency: v.optional(v.string()),
    // Responsible party (billing / decisions), when different from the POA
    responsiblePartyName: v.optional(v.string()),
    responsiblePartyRelationship: v.optional(v.string()),
    responsiblePartyPhone: v.optional(v.string()),

    // Insurance (structured)
    insurancePrimary: v.optional(v.string()),   // primary carrier name
    insurancePrimaryId: v.optional(v.string()),
    insuranceSecondary: v.optional(v.string()),
    insuranceSecondaryId: v.optional(v.string()),
    medicaidNumber: v.optional(v.string()),
    medicareNumber: v.optional(v.string()),

    // Welcome / front-desk info
    preferredName: v.optional(v.string()),      // how they like to be addressed
    chalkName: v.optional(v.string()),           // spelling for the chalk sign
    shirtSize: v.optional(v.string()),           // XS/S/M/L/XL/2XL/3XL
    dietaryRestrictions: v.optional(v.string()),
    allergies: v.optional(v.string()),
    hobbies: v.optional(v.string()),
    transportNeeds: v.optional(v.string()),      // for driver
    mobilityAids: v.optional(v.string()),        // for CNA / clinical
    primaryPhysician: v.optional(v.string()),    // for clinical / nursing
    insuranceInfo: v.optional(v.string()),       // for billing

    // Preferences (for departmental notifications)
    laundryService: v.optional(v.boolean()),
    phoneMount: v.optional(v.boolean()),
    tvMount: v.optional(v.boolean()),

    createdBy: v.id("users"),

    // Which facility location this resident/prospect belongs to
    locationId: v.optional(v.id("locations")),

    // Marketing campaign this lead was attributed to (optional)
    campaignId: v.optional(v.id("campaigns")),

    // Sales follow-up tracking
    nextFollowUpDate: v.optional(v.string()), // ISO date string (YYYY-MM-DD)

    // Set when a lead is disqualified/lost, so it stops showing in the active pipeline
    // while still being trackable for loss-reason reporting.
    lostAt: v.optional(v.string()), // ISO timestamp
    lostReason: v.optional(
      v.union(
        v.literal("chose_competitor"),
        v.literal("cost"),
        v.literal("passed_away"),
        v.literal("chose_home_care"),
        v.literal("not_ready"),
        v.literal("unresponsive"),
        v.literal("other"),
      ),
    ),
    lostNotes: v.optional(v.string()),

    // Placement agency that referred this person (e.g. A Place for Mom), and their advisor
    agencyId: v.optional(v.id("placement_agencies")),
    agencyAdvisor: v.optional(v.string()),
    agencyFeePaidOn: v.optional(v.string()), // YYYY-MM-DD the referral fee was paid
  })
    .index("by_stage", ["stage"])
    .index("by_assigned", ["assignedTo"])
    .index("by_location", ["locationId"])
    .index("by_location_and_stage", ["locationId", "stage"])
    .index("by_campaign", ["campaignId"])
    .index("by_agency", ["agencyId"]),

  placement_agencies: defineTable({
    name: v.string(),
    locationId: v.optional(v.id("locations")), // undefined = shared by every community
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    website: v.optional(v.string()),
    feeType: v.union(v.literal("percent_of_rent"), v.literal("flat"), v.literal("none")),
    feePercent: v.optional(v.number()), // % of first month's rent
    feeFlatCents: v.optional(v.number()),
    paymentTerms: v.optional(v.string()),
    contractOnFile: v.boolean(),
    notes: v.optional(v.string()),
    isActive: v.boolean(),
    createdBy: v.id("users"),
    updatedAt: v.string(),
  }).index("by_location", ["locationId"]),

  // Outside care providers: home health, hospice, physicians, pharmacies, therapy
  care_partners: defineTable({
    name: v.string(),
    type: v.union(
      v.literal("home_health"), v.literal("hospice"), v.literal("physician"),
      v.literal("pharmacy"), v.literal("therapy"), v.literal("other"),
    ),
    locationId: v.optional(v.id("locations")), // undefined = shared by every community
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    fax: v.optional(v.string()),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    website: v.optional(v.string()),
    notes: v.optional(v.string()),
    isActive: v.boolean(),
    createdBy: v.id("users"),
    updatedAt: v.string(),
  }).index("by_location", ["locationId"]),

  // Which partners serve which residents. Ended links are kept as history.
  resident_care_partners: defineTable({
    leadId: v.id("leads"),
    partnerId: v.id("care_partners"),
    locationId: v.id("locations"),
    role: v.optional(v.string()),       // e.g. "PT 2x/week", "Primary physician"
    startedOn: v.optional(v.string()),  // YYYY-MM-DD
    endedOn: v.optional(v.string()),    // YYYY-MM-DD; set when the partner stops serving them
    addedByName: v.string(),
    addedAt: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_partner_and_location", ["partnerId", "locationId"]),

  emergency_contacts: defineTable({
    leadId: v.id("leads"),
    name: v.string(),
    relationship: v.string(),
    phone: v.string(),
    altPhone: v.optional(v.string()),
    email: v.optional(v.string()),
    isPrimary: v.boolean(),
    canMakeDecisions: v.boolean(), // authorized to make medical/financial decisions
    order: v.number(), // display order
    createdBy: v.id("users"),
  }).index("by_lead", ["leadId"]),

  app_settings: defineTable({
    key: v.string(),   // e.g. "accountant_email", "sender_email"
    value: v.string(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_key", ["key"]),

  // ── Staff Compliance ─────────────────────────────────────────────────────
  staff_certifications: defineTable({
    userId: v.id("users"),
    type: v.union(
      v.literal("cna_license"),
      v.literal("cpr_first_aid"),
      v.literal("food_handler"),
      v.literal("background_check"),
      v.literal("tb_test"),
      v.literal("other"),
    ),
    certNumber: v.optional(v.string()),
    issuedDate: v.optional(v.string()),
    expiryDate: v.optional(v.string()),
    issuingBody: v.optional(v.string()),
    notes: v.optional(v.string()),
    // Scanned copy of the card, license or report
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    status: v.union(
      v.literal("current"),
      v.literal("expiring_soon"),  // within 60 days
      v.literal("expired"),
      v.literal("pending"),
    ),
    updatedBy: v.id("users"),
  })
    .index("by_user", ["userId"])
    .index("by_type", ["type"])
    .index("by_user_and_type", ["userId", "type"]),

  staff_training: defineTable({
    userId: v.id("users"),
    year: v.number(),             // e.g. 2025
    topic: v.string(),            // Utah R432-270 training topic key
    completedDate: v.optional(v.string()),
    hoursCompleted: v.optional(v.number()),
    trainerName: v.optional(v.string()),
    notes: v.optional(v.string()),
    isComplete: v.boolean(),
    updatedBy: v.id("users"),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_year", ["userId", "year"])
    .index("by_year", ["year"]),

  staff_orientation: defineTable({
    userId: v.id("users"),
    hireDate: v.string(),
    orientationDueDate: v.string(),    // hire + 30 days
    orientationCompletedDate: v.optional(v.string()),
    // 16-hr training (non-CNAs)
    coreTrainingRequired: v.boolean(),  // false for CNAs
    coreTrainingHoursCompleted: v.optional(v.number()),
    coreTrainingCompletedDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    updatedBy: v.id("users"),
  })
    .index("by_user", ["userId"]),

  // Phase 4 staff readiness: one row per employee (DACS, TB, CPR, orientation checklist, 1:1 flags)
  staff_readiness: defineTable({
    userId: v.id("users"),
    locationId: v.optional(v.id("locations")),
    // UCA 26B-2-120 DACS background clearance
    dacsNumber: v.optional(v.string()),
    dacsStatus: v.optional(dacsStatusValidator),
    dacsClearedOn: v.optional(v.string()),   // YYYY-MM-DD
    dacsExpiresOn: v.optional(v.string()),   // YYYY-MM-DD renewal date
    // R432-270-9(14) TB testing
    tbMethod: v.optional(tbMethodValidator),
    tbBaselineDate: v.optional(v.string()),
    tbBaselineResult: v.optional(staffTbResultValidator),
    tbKnownPositive: v.optional(v.boolean()),
    tbAnnualScreenDate: v.optional(v.string()),
    // R432-270-27(1) life-safety certifications
    cprExpiresOn: v.optional(v.string()),
    firstAidExpiresOn: v.optional(v.string()),
    heimlichExpiresOn: v.optional(v.string()),
    // R432-270-9(8): who needs the 16-hour 1:1 training (unset = derived from role)
    directCare: v.optional(v.boolean()),
    cnaExempt: v.optional(v.boolean()),
    // R432-270-9(7) 30-day orientation checklist (bounded: one entry per required topic)
    orientationItems: v.optional(v.record(v.string(), v.object({
      completedOn: v.string(),
      byName: v.string(),
      byId: v.id("users"),
    }))),
    orientationSignedOn: v.optional(v.string()),
    orientationSignedById: v.optional(v.id("users")),
    orientationSignedByName: v.optional(v.string()),
    updatedAt: v.string(),
    updatedBy: v.id("users"),
  }).index("by_user", ["userId"]),

  // R432-270-9(8)-(9) documented one-on-one job training, logged per session by the trainer
  staff_one_on_one_sessions: defineTable({
    userId: v.id("users"),
    locationId: v.optional(v.id("locations")),
    date: v.string(),             // YYYY-MM-DD
    hours: v.number(),
    topic: v.string(),
    trainerName: v.string(),
    trainerId: v.optional(v.id("users")),
    secureUnit: v.boolean(),      // counts toward the 4-hour secure-unit bucket
    recordedBy: v.id("users"),
    recordedAt: v.string(),
  }).index("by_user_and_date", ["userId", "date"]),

  fire_drills: defineTable({
    drillType: v.union(v.literal("fire"), v.literal("disaster")),
    drillDate: v.string(),           // ISO date
    shift: v.union(
      v.literal("day"),
      v.literal("evening"),
      v.literal("night"),
      v.literal("all"),
    ),
    quarter: v.optional(v.number()),  // 1-4 for fire drills
    year: v.number(),
    participantCount: v.optional(v.number()),
    evacuationTimeMinutes: v.optional(v.number()),
    issues: v.optional(v.string()),
    correctiveActions: v.optional(v.string()),
    conductedBy: v.string(),
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    // Per community (older drills predate this)
    locationId: v.optional(v.id("locations")),
    // Each resident's ability to evacuate during this drill (R432-270-25)
    evacuations: v.optional(v.array(v.object({
      leadId: v.id("leads"),
      name: v.string(),
      ability: v.union(v.literal("independent"), v.literal("assisted"), v.literal("unable")),
      note: v.optional(v.string()),
    }))),
  })
    .index("by_year", ["year"])
    .index("by_type_and_year", ["drillType", "year"])
    .index("by_location_and_date", ["locationId", "drillDate"]),

  medications: defineTable({
    leadId: v.id("leads"),
    name: v.string(),
    dose: v.string(),
    route: v.union(
      v.literal("oral"),
      v.literal("topical"),
      v.literal("injection"),
      v.literal("inhaled"),
      v.literal("other"),
    ),
    frequency: v.string(),
    type: v.union(v.literal("scheduled"), v.literal("prn")),
    timeWindows: v.array(v.string()), // ["morning","noon","evening","bedtime"]
    instructions: v.optional(v.string()),
    prescriber: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    isActive: v.boolean(),
    // Supply tracking for the refill loop (undefined = not tracked)
    dosesRemaining: v.optional(v.number()),
    sourceOrderId: v.optional(v.id("physician_orders")),
    openRefillRequestId: v.optional(v.id("refill_requests")),
    // Controlled substances are counted every shift with discrepancy flagging
    isControlled: v.optional(v.boolean()),
    // Charted from a received document after staff confirmed the signed order
    sourceImportId: v.optional(v.id("chart_imports")),
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_active", ["leadId", "isActive"]),

  // Shift-to-shift physical counts of controlled substances
  controlled_counts: defineTable({
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night")),
    expectedCount: v.number(),
    actualCount: v.number(),
    countedBy: v.id("users"),
    witnessName: v.optional(v.string()),
    note: v.optional(v.string()),
    countedAt: v.string(),
    status: v.union(v.literal("ok"), v.literal("discrepancy"), v.literal("resolved")),
    resolvedBy: v.optional(v.id("users")),
    resolvedAt: v.optional(v.string()),
    resolutionNote: v.optional(v.string()),
  })
    .index("by_medication", ["medicationId"])
    .index("by_status", ["status"])
    .index("by_counted_at", ["countedAt"]),

  // Auto-generated when a medication runs low; the physician signs a new order to restart the fill
  refill_requests: defineTable({
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    linkId: v.optional(v.id("physician_links")),
    physicianName: v.string(),
    medicationName: v.string(),
    dose: v.string(),
    dosesRemainingAtRequest: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("ordered"),
      v.literal("declined"),
      v.literal("cancelled"),
    ),
    requestedAt: v.string(),
    resolvedAt: v.optional(v.string()),
    declinedReason: v.optional(v.string()),
    orderId: v.optional(v.id("physician_orders")),
  })
    .index("by_status", ["status"])
    .index("by_link_and_status", ["linkId", "status"])
    .index("by_lead", ["leadId"]),

  // Secure no-login portal links handed to outside physicians so they can send orders
  physician_links: defineTable({
    physicianName: v.string(),
    practiceName: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    token: v.string(),
    isActive: v.boolean(),
    locationId: v.optional(v.id("locations")),
    createdBy: v.id("users"),
  })
    .index("by_token", ["token"])
    .index("by_active", ["isActive"]),

  // Medication orders flowing physician -> pharmacy -> resident eMAR
  physician_orders: defineTable({
    source: v.union(v.literal("portal"), v.literal("staff")),
    linkId: v.optional(v.id("physician_links")),
    physicianName: v.string(),
    physicianPractice: v.optional(v.string()),
    // As written by the physician; staff match this to an actual resident
    residentFirstName: v.string(),
    residentLastName: v.string(),
    residentDob: v.optional(v.string()), // YYYY-MM-DD
    leadId: v.optional(v.id("leads")),
    medicationName: v.string(),
    dose: v.string(),
    route: v.union(
      v.literal("oral"),
      v.literal("topical"),
      v.literal("injection"),
      v.literal("inhaled"),
      v.literal("other"),
    ),
    frequency: v.string(),
    type: v.union(v.literal("scheduled"), v.literal("prn")),
    instructions: v.optional(v.string()),
    quantity: v.optional(v.string()),
    refills: v.optional(v.number()),
    orderFileStorageId: v.optional(v.id("_storage")),
    orderFileName: v.optional(v.string()),
    status: v.union(
      v.literal("received"),
      v.literal("processing"),
      v.literal("filled"),
      v.literal("delivered"),
      v.literal("rejected"),
    ),
    submittedAt: v.string(),
    matchedAt: v.optional(v.string()),
    matchedBy: v.optional(v.id("users")),
    filledAt: v.optional(v.string()),
    filledBy: v.optional(v.id("users")),
    deliveredAt: v.optional(v.string()),
    deliveredBy: v.optional(v.id("users")),
    rejectedReason: v.optional(v.string()),
    medicationId: v.optional(v.id("medications")),
    locationId: v.optional(v.id("locations")),
    // Set when this order is a refill: delivery restocks the existing eMAR medication
    refillOfMedicationId: v.optional(v.id("medications")),
    refillRequestId: v.optional(v.id("refill_requests")),
    // Included in an order sheet downloaded for the pharmacy
    // A nurse or administrator ordered this despite a matching resident allergy (rule 2.6)
    allergyOverride: v.optional(v.object({ leadId: v.id("leads"), reason: v.string(), by: v.id("users"), at: v.string() })),
    sentToPharmacyAt: v.optional(v.string()),
  }).index("by_status", ["status"]).index("by_lead", ["leadId"]),

  med_administrations: defineTable({
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    date: v.string(),           // "YYYY-MM-DD"
    timeWindow: v.string(),     // "morning" | "noon" | "evening" | "bedtime" | "prn"
    administeredAt: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("given"),
      v.literal("refused"),
      v.literal("held"),
      v.literal("na"),
    ),
    note: v.optional(v.string()),
    administeredBy: v.optional(v.id("users")),
    prnReason: v.optional(v.string()),
    // PRN effectiveness follow-up, recorded about an hour after the dose
    prnEffectiveness: v.optional(v.union(v.literal("effective"), v.literal("partial"), v.literal("not_effective"))),
    prnFollowUpNote: v.optional(v.string()),
    prnFollowUpAt: v.optional(v.string()),
    prnFollowUpBy: v.optional(v.id("users")),
    // Structured refusal reason and whether the RN was told
    refusalReason: v.optional(v.union(
      v.literal("declined"), v.literal("asleep"), v.literal("nausea"), v.literal("side_effects"),
      v.literal("swallowing"), v.literal("out_of_building"), v.literal("npo"), v.literal("other"),
    )),
    rnNotified: v.optional(v.boolean()),
    // Controlled substance given: the second staff member who witnessed it with their own PIN
    witnessedBy: v.optional(v.id("users")),
    witnessedByName: v.optional(v.string()),
    // Why an already-charted dose was charted again (MAR correction)
    correctionReason: v.optional(v.string()),
  })
    .index("by_lead_and_date", ["leadId", "date"])
    .index("by_medication", ["medicationId"])
    .index("by_date", ["date"]),

  recordings: defineTable({
    leadId: v.id("leads"),
    label: v.string(),           // e.g. "Deposit Call", "Assessment"
    storageId: v.id("_storage"),
    fileName: v.string(),
    durationSeconds: v.optional(v.number()),
    transcript: v.optional(v.string()),
    extractedFields: v.optional(v.string()), // JSON blob of extracted fields
    transcribedAt: v.optional(v.string()),
    createdBy: v.id("users"),
  })
    .index("by_lead", ["leadId"]),

  sign_requests: defineTable({
    leadId: v.id("leads"),
    docType: v.string(),
    token: v.string(),          // unique UUID used in the public signing URL
    recipientName: v.string(),
    recipientEmail: v.string(),
    residentName: v.string(),
    docLabel: v.string(),
    status: v.union(v.literal("pending"), v.literal("signed"), v.literal("expired")),
    signedAt: v.optional(v.string()),
    signatureStorageId: v.optional(v.id("_storage")), // PNG of drawn signature
    senderEmail: v.string(),    // from address used in the email
    createdBy: v.id("users"),
  })
    .index("by_token", ["token"])
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"]),

  documents: defineTable({
    leadId: v.id("leads"),
    docType: v.string(), // key from DOCUMENT_TYPES
    status: v.union(
      v.literal("not_started"),
      v.literal("sent"),
      v.literal("signed"),
      v.literal("received"),
      v.literal("na"),
    ),
    notes: v.optional(v.string()),
    // File storage (uploaded scan)
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    // E-sign tracking
    signedAt: v.optional(v.string()),
    sentAt: v.optional(v.string()),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_type", ["leadId", "docType"])
    .index("by_status", ["status"]),

  activities: defineTable({
    leadId: v.id("leads"),
    userId: v.id("users"),
    type: v.union(
      v.literal("note"),
      v.literal("stage_change"),
      v.literal("call"),
      v.literal("tour"),
      v.literal("email"),
    ),
    content: v.string(),
    metadata: v.optional(v.string()), // JSON string for extra data
  })
    .index("by_lead", ["leadId"]),

  work_orders: defineTable({
    leadId: v.optional(v.id("leads")),    // nullable for facility-wide orders
    // Which location this order belongs to. Derived from the lead's location when
    // leadId is set; otherwise set directly (staff use their own, corporate must choose).
    locationId: v.optional(v.id("locations")),
    residentName: v.optional(v.string()),
    unitNumber: v.optional(v.string()),
    orderType: v.union(
      v.literal("laundry"),
      v.literal("phone_mount"),
      v.literal("tv_mount"),
      v.literal("general"),
      v.literal("plumbing"),
      v.literal("electrical"),
      v.literal("hvac"),
      v.literal("housekeeping"),
    ),
    location: v.optional(v.string()),     // room/area description
    priority: v.union(
      v.literal("low"),
      v.literal("normal"),
      v.literal("urgent"),
    ),
    description: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    assignedTo: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),        // ISO date string
    completedAt: v.optional(v.string()),
    completionNote: v.optional(v.string()), // required on completion
    photoStorageId: v.optional(v.id("_storage")), // optional photo attachment
    createdBy: v.id("users"),
    // Vendor & cost fields (added in milestone-44)
    vendorId: v.optional(v.id("vendors")),
    cost: v.optional(v.number()),
    billResident: v.optional(v.boolean()), // set on completion when the resident pays for this work
  })
    .index("by_status", ["status"])
    .index("by_lead", ["leadId"])
    .index("by_assigned", ["assignedTo"])
    .index("by_vendor", ["vendorId"])
    .index("by_location", ["locationId"])
    .index("by_location_and_status_and_completed", ["locationId", "status", "completedAt"]),

  vendors: defineTable({
    name: v.string(),
    category: v.union(
      v.literal("plumbing"),
      v.literal("electrical"),
      v.literal("hvac"),
      v.literal("general"),
      v.literal("landscaping"),
      v.literal("pest_control"),
      v.literal("cleaning"),
      v.literal("security"),
      v.literal("it"),
      v.literal("other"),
    ),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    website: v.optional(v.string()),
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
    isPreferred: v.boolean(),
    isActive: v.boolean(),
    createdBy: v.id("users"),
  })
    .index("by_category", ["category"])
    .index("by_active", ["isActive"]),

  // One rating per vendor visit (milestone-111). visitDate is a local YYYY-MM-DD day.
  vendor_reviews: defineTable({
    vendorId: v.id("vendors"),
    vendorName: v.string(),
    locationId: v.id("locations"),
    visitDate: v.string(),
    rating: v.union(v.literal("good"), v.literal("fair"), v.literal("poor")),
    notes: v.optional(v.string()),
    reviewedById: v.id("users"),
    reviewedByName: v.string(),
    reviewedAt: v.string(),
  })
    .index("by_vendor_and_date", ["vendorId", "visitDate"])
    .index("by_location_and_date", ["locationId", "visitDate"])
    .index("by_location_and_rating_and_date", ["locationId", "rating", "visitDate"]),

  work_order_templates: defineTable({
    title: v.string(),
    orderType: v.union(
      v.literal("laundry"),
      v.literal("phone_mount"),
      v.literal("tv_mount"),
      v.literal("general"),
      v.literal("plumbing"),
      v.literal("electrical"),
      v.literal("hvac"),
      v.literal("housekeeping"),
    ),
    priority: v.union(
      v.literal("low"),
      v.literal("normal"),
      v.literal("urgent"),
    ),
    description: v.string(),
    location: v.optional(v.string()),
    vendorId: v.optional(v.id("vendors")),
    assignedTo: v.optional(v.id("users")),
    // Recurrence
    recurrence: v.union(
      v.literal("none"),
      v.literal("daily"),
      v.literal("weekly"),
      v.literal("biweekly"),
      v.literal("monthly"),
      v.literal("quarterly"),
    ),
    dayOfWeek: v.optional(v.number()),   // 0–6 for weekly/biweekly
    dayOfMonth: v.optional(v.number()),  // 1–31 for monthly/quarterly
    isActive: v.boolean(),
    lastTriggeredAt: v.optional(v.string()),
    nextDueDate: v.optional(v.string()),
    createdBy: v.id("users"),
  })
    .index("by_active", ["isActive"])
    .index("by_recurrence", ["recurrence"]),

  notifications: defineTable({
    userId: v.id("users"),         // recipient
    type: v.string(),              // "work_order", "laundry", "service_request", "move_in"
    title: v.string(),
    body: v.string(),
    leadId: v.optional(v.id("leads")),
    workOrderId: v.optional(v.id("work_orders")),
    readAt: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_read", ["userId", "readAt"]),

  notification_preferences: defineTable({
    userId: v.id("users"),
    overdueTaskAlerts: v.boolean(),
    moveInAlerts: v.boolean(),
    eSignAlerts: v.boolean(),
    documentAlerts: v.boolean(),
    // New alert types (milestone-46)
    workOrderOverdueAlerts: v.optional(v.boolean()),
    familyMessageAlerts: v.optional(v.boolean()),
    incidentAlerts: v.optional(v.boolean()),
    medPassAlerts: v.optional(v.boolean()),
    timeOffAlerts: v.optional(v.boolean()),
    // Clinical care plan review reminders (milestone-55)
    carePlanReviewAlerts: v.optional(v.boolean()),
    // Weight loss and overdue reassessments / service plans (milestone-73)
    clinicalReviewAlerts: v.optional(v.boolean()),
  }).index("by_user", ["userId"]),

  billing_rates: defineTable({
    leadId: v.id("leads"),
    roomRate: v.number(),            // monthly room charge
    careRate: v.number(),            // monthly care level charge
    otherRate: v.optional(v.number()), // other recurring charges
    otherLabel: v.optional(v.string()),
    effectiveDate: v.string(),       // ISO date string
    notes: v.optional(v.string()),
    // What the rate was built from on the community rate card (names, for display)
    apartment: v.optional(v.string()),
    careLevel: v.optional(v.string()),
    medLevel: v.optional(v.string()),
    incontinenceLevel: v.optional(v.string()),
    addons: v.optional(v.array(v.string())),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  }).index("by_lead", ["leadId"]),

  // Monthly rate card per community: apartments, care levels, add-ons
  rate_card_items: defineTable({
    locationId: v.id("locations"),
    group: rateGroupValidator,
    name: v.string(),
    minCents: v.number(),
    maxCents: v.optional(v.number()),
    isStartingAt: v.optional(v.boolean()),
    note: v.optional(v.string()),
    sortOrder: v.number(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_location", ["locationId"]),

  // Price list of billable extras, per community
  charge_items: defineTable({
    locationId: v.id("locations"),
    name: v.string(),
    category: chargeCategoryValidator,
    priceCents: v.number(),
    unit: v.string(),             // "each", "trip", "pack", "hour"...
    isActive: v.boolean(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_location", ["locationId"]),

  // Extras posted to a resident's account; billed when an invoice picks them up
  resident_charges: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    itemId: v.optional(v.id("charge_items")),
    description: v.string(),
    category: chargeCategoryValidator,
    quantity: v.number(),
    unit: v.string(),
    unitPriceCents: v.number(),
    amountCents: v.number(),
    serviceDate: v.string(),      // YYYY-MM-DD, local calendar day
    note: v.optional(v.string()),
    status: v.union(v.literal("unbilled"), v.literal("billed"), v.literal("void")),
    invoiceId: v.optional(v.id("invoices")),
    postedBy: v.id("users"),
    postedByName: v.string(),
    postedAt: v.string(),
    voidedByName: v.optional(v.string()),
    voidedAt: v.optional(v.string()),
    voidReason: v.optional(v.string()),
  })
    .index("by_lead_and_status", ["leadId", "status"])
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_invoice", ["invoiceId"]),

  // Charges suggested by completed services; billing confirms (posts a resident charge) or skips
  charge_suggestions: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    source: suggestionSourceValidator,
    sourceId: v.string(),          // ride / dining order / work order id
    itemId: v.optional(v.id("charge_items")),
    description: v.string(),
    category: chargeCategoryValidator,
    quantity: v.number(),
    unit: v.string(),
    unitPriceCents: v.number(),
    serviceDate: v.string(),       // YYYY-MM-DD, community local day
    detail: v.optional(v.string()),
    createdByName: v.string(),
    status: v.union(v.literal("pending"), v.literal("confirmed"), v.literal("skipped")),
    chargeId: v.optional(v.id("resident_charges")),
    decidedByName: v.optional(v.string()),
    decidedAt: v.optional(v.string()),
    skipReason: v.optional(v.string()),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_lead_and_status", ["leadId", "status"])
    .index("by_source_and_source_id", ["source", "sourceId"]),

  invoices: defineTable({
    leadId: v.id("leads"),
    invoiceNumber: v.string(),       // e.g. "INV-2024-001"
    periodStart: v.string(),         // ISO date
    periodEnd: v.string(),           // ISO date
    roomCharge: v.number(),
    careCharge: v.number(),
    otherCharge: v.optional(v.number()),
    otherLabel: v.optional(v.string()),
    // Itemized extras pulled from resident_charges (dollars, like the other charge fields)
    extrasCharge: v.optional(v.number()),
    totalAmount: v.number(),
    status: v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("paid"),
      v.literal("overdue"),
      v.literal("void"),
    ),
    dueDate: v.optional(v.string()),
    paidDate: v.optional(v.string()),
    paidAmount: v.optional(v.number()),
    paidOnline: v.optional(v.boolean()), // set when a family payment through checkout settled it
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"]),

  // Online statement payments made by family through Hercules Commerce checkout
  family_payments: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    invoiceId: v.id("invoices"),
    invoiceNumber: v.string(),
    residentName: v.string(),
    familyAccessId: v.id("family_access"),
    payerName: v.string(),
    amountCents: v.number(),
    customerId: v.string(),
    checkoutSessionId: v.string(),
    status: v.union(v.literal("pending"), v.literal("paid"), v.literal("expired"), v.literal("failed")),
    paidAt: v.optional(v.string()),
    // False when the invoice was already paid or voided by the time the money arrived
    appliedToInvoice: v.optional(v.boolean()),
    checks: v.number(),
  })
    .index("by_invoice_and_status", ["invoiceId", "status"])
    .index("by_family_and_status", ["familyAccessId", "status"])
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  message_threads: defineTable({
    // Either a DM between two users, a resident-linked group thread, or a staff group channel
    type: v.union(v.literal("direct"), v.literal("resident"), v.literal("group")),
    // For direct: sorted pair of user IDs stored as a string key for dedup
    dmKey: v.optional(v.string()),
    // For resident threads
    leadId: v.optional(v.id("leads")),
    subject: v.optional(v.string()),
    // All participant user IDs
    participantIds: v.array(v.id("users")),
    lastMessageAt: v.optional(v.string()),
    lastMessagePreview: v.optional(v.string()),
    createdBy: v.id("users"),
  })
    .index("by_dm_key", ["dmKey"])
    .index("by_lead", ["leadId"])
    .index("by_last_message", ["lastMessageAt"]),

  messages: defineTable({
    threadId: v.id("message_threads"),
    senderId: v.id("users"),
    body: v.string(),
    readBy: v.array(v.id("users")),
  })
    .index("by_thread", ["threadId"]),

  // One row per person per staff conversation, so lists and unread badges never read message history
  thread_members: defineTable({
    threadId: v.id("message_threads"),
    userId: v.id("users"),
    lastMessageAt: v.string(), // ISO timestamp of the thread's newest message, "" when empty
    unreadCount: v.number(),
  })
    .index("by_user_and_last", ["userId", "lastMessageAt"])
    .index("by_user_and_unread", ["userId", "unreadCount"])
    .index("by_thread_and_user", ["threadId", "userId"]),

  move_out_checklists: defineTable({
    leadId: v.id("leads"),
    // Room inspection
    roomInspectionDone: v.optional(v.boolean()),
    roomConditionNotes: v.optional(v.string()),
    // Key / fob / access
    keysReturned: v.optional(v.boolean()),
    keysNotes: v.optional(v.string()),
    // Billing
    finalBillSent: v.optional(v.boolean()),
    finalBillPaid: v.optional(v.boolean()),
    billingNotes: v.optional(v.string()),
    // Documents
    releaseFormSigned: v.optional(v.boolean()),
    medicalRecordsTransferred: v.optional(v.boolean()),
    documentsNotes: v.optional(v.string()),
    // Personal belongings
    belongingsRemoved: v.optional(v.boolean()),
    belongingsNotes: v.optional(v.string()),
    // Housekeeping
    roomCleaned: v.optional(v.boolean()),
    housekeepingNotes: v.optional(v.string()),
    // Move-out reason
    moveOutReason: v.optional(v.string()),
    // Notifications sent
    notificationsSent: v.optional(v.boolean()),
    notificationsSentAt: v.optional(v.string()),
    // Overall
    completedAt: v.optional(v.string()),
    completedBy: v.optional(v.id("users")),
    updatedBy: v.optional(v.id("users")),
  }).index("by_lead", ["leadId"]),

  appointments: defineTable({
    leadId: v.optional(v.id("leads")),       // nullable for non-lead appointments
    title: v.string(),
    type: appointmentTypeValidator,
    // Outside visits (doctor, dental, eye, hearing...)
    providerName: v.optional(v.string()),
    providerPhone: v.optional(v.string()),
    reason: v.optional(v.string()),
    visitSummary: v.optional(v.string()),    // what the provider said, recorded after the visit
    followUpOn: v.optional(v.string()),      // YYYY-MM-DD the provider wants to see them again
    outcomeByName: v.optional(v.string()),
    startTime: v.string(),   // ISO 8601 UTC
    endTime: v.string(),     // ISO 8601 UTC
    allDay: v.optional(v.boolean()),
    location: v.optional(v.string()),
    notes: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    status: v.union(
      v.literal("scheduled"),
      v.literal("completed"),
      v.literal("cancelled"),
      v.literal("no_show"),
    ),
    reminderSent: v.optional(v.boolean()),
    createdBy: v.id("users"),
    // Set for tours booked from the website, so open times are checked per community
    locationId: v.optional(v.id("locations")),
    bookedOnline: v.optional(v.boolean()),
  })
    .index("by_lead", ["leadId"])
    .index("by_start", ["startTime"])
    .index("by_location_and_start", ["locationId", "startTime"])
    .index("by_assigned", ["assignedTo"]),

  // ── CNA care charting ────────────────────────────────────────────────────────

  // A resident's recurring personal-care tasks (ADLs), charted once per scheduled shift
  care_tasks: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    type: v.union(
      v.literal("bathing"),
      v.literal("dressing"),
      v.literal("grooming"),
      v.literal("toileting"),
      v.literal("repositioning"),
      v.literal("meal"),
      v.literal("mobility"),
      v.literal("eating"),
      v.literal("skin"),
      v.literal("behavioral"),
      v.literal("other"),
    ),
    label: v.string(), // the intervention caregivers carry out
    shifts: v.array(v.union(v.literal("day"), v.literal("evening"), v.literal("night"))),
    assistLevel: v.optional(
      v.union(v.literal("independent"), v.literal("standby"), v.literal("one_assist"), v.literal("two_assist")),
    ),
    instructions: v.optional(v.string()),
    // Care plan fields: each task is a line of the resident's shift care plan
    goal: v.optional(v.string()),
    frequency: v.optional(v.string()),
    isActive: v.boolean(), // false = resolved
    deactivatedAt: v.optional(v.string()), // ISO 8601 UTC; shifts after this aren't expected
    resolvedBy: v.optional(v.id("users")),
    createdBy: v.id("users"),
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_isActive", ["leadId", "isActive"]),

  care_charts: defineTable({
    taskId: v.id("care_tasks"),
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    date: v.string(), // YYYY-MM-DD the shift started on (night shift runs past midnight)
    shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night")),
    status: v.union(v.literal("done"), v.literal("refused"), v.literal("not_needed")),
    reason: v.optional(v.string()),
    mealPercent: v.optional(v.number()),
    note: v.optional(v.string()),
    chartedBy: v.id("users"),
    chartedAt: v.string(), // ISO 8601 UTC
  })
    .index("by_date_and_shift", ["date", "shift"])
    .index("by_location_and_date_and_shift", ["locationId", "date", "shift"])
    .index("by_task_and_date_and_shift", ["taskId", "date", "shift"]),

  // ── Shift handoff ───────────────────────────────────────────────────────────

  // Outgoing staff notes for one community's shift (the summary itself is built live)
  shift_handoffs: defineTable({
    locationId: v.id("locations"),
    date: v.string(), // YYYY-MM-DD the shift started on
    shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night")),
    notes: v.string(),
    notesBy: v.optional(v.id("users")),
    notesUpdatedAt: v.optional(v.string()), // ISO 8601 UTC
  }).index("by_location_and_date_and_shift", ["locationId", "date", "shift"]),

  // Incoming staff confirming they read a handoff
  shift_handoff_acks: defineTable({
    handoffId: v.id("shift_handoffs"),
    userId: v.id("users"),
    userName: v.string(),
    acknowledgedAt: v.string(), // ISO 8601 UTC
  })
    .index("by_handoff", ["handoffId"])
    .index("by_handoff_and_user", ["handoffId", "userId"]),

  // Short per-resident notes from the outgoing shift ("watch for…", "family visiting at 3").
  // Append-only so each note keeps its author and time; shown on the handoff and the resident's History.
  handoff_notes: defineTable({
    handoffId: v.id("shift_handoffs"),
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    date: v.string(), // YYYY-MM-DD the shift started on
    shift: v.union(v.literal("day"), v.literal("evening"), v.literal("night")),
    text: v.string(),
    authorId: v.id("users"),
    authorName: v.string(),
    createdAt: v.string(), // ISO 8601 UTC
  })
    .index("by_handoff_and_lead", ["handoffId", "leadId"])
    .index("by_lead", ["leadId"]),

  // ── Housekeeping & laundry ───────────────────────────────────────────────────

  // One row per resident when their cleaning plan differs from the care-level default
  housekeeping_schedules: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    frequency: v.union(v.literal("daily"), v.literal("twice_weekly"), v.literal("weekly")),
    cleaningDays: v.array(v.number()), // 0 (Sun) – 6 (Sat); ignored for daily
    laundryDay: v.optional(v.number()), // 0 – 6, used when the resident has laundry service
    notes: v.optional(v.string()),
    updatedBy: v.id("users"),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  housekeeping_logs: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    date: v.string(), // YYYY-MM-DD, the community's calendar day
    kind: v.union(v.literal("cleaning"), v.literal("laundry")),
    status: v.union(v.literal("done"), v.literal("skipped")),
    skipReason: v.optional(v.string()),
    completedBy: v.id("users"),
    completedAt: v.string(), // ISO 8601 UTC
  })
    .index("by_date", ["date"])
    .index("by_location_and_date", ["locationId", "date"])
    .index("by_lead_and_date", ["leadId", "date"]),

  // Housekeeping section planner: one plan per community splitting apartments and
  // common-area zones among housekeepers. Bounded by the community's apartment count.
  housekeeping_section_plans: defineTable({
    locationId: v.id("locations"),
    sections: v.array(v.object({ name: v.string(), staffId: v.optional(v.id("users")) })),
    rooms: v.array(v.object({ roomNumber: v.string(), section: v.number() })),
    zones: v.array(v.object({ name: v.string(), section: v.number() })),
    // Housekeepers out on a day; pruned to recent dates on every write
    absences: v.array(v.object({ date: v.string(), section: v.number(), reason: v.string() })),
    updatedBy: v.id("users"),
    updatedAt: v.optional(v.string()), // ISO 8601 UTC
  }).index("by_location", ["locationId"]),

  // Common-area zones checked off on a day (rooms use housekeeping_logs)
  housekeeping_zone_logs: defineTable({
    locationId: v.id("locations"),
    date: v.string(), // YYYY-MM-DD
    zone: v.string(),
    completedBy: v.id("users"),
    completedAt: v.string(), // ISO 8601 UTC
  }).index("by_location_and_date", ["locationId", "date"]),

  // ── Transportation ───────────────────────────────────────────────────────────

  rides: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")), // copied from the resident for scoping
    residentName: v.string(),                  // denormalized for the driver's run sheet
    pickupTime: v.string(),                    // ISO 8601 UTC
    returnTime: v.optional(v.string()),        // ISO 8601 UTC, expected pickup for the trip home
    destination: v.string(),
    destinationAddress: v.optional(v.string()),
    purpose: v.union(
      v.literal("medical"),
      v.literal("outing"),
      v.literal("errand"),
      v.literal("other"),
    ),
    escortNeeded: v.boolean(),
    wheelchairVan: v.boolean(),
    notes: v.optional(v.string()),
    driverId: v.optional(v.id("users")),
    appointmentId: v.optional(v.id("appointments")),
    status: v.union(
      v.literal("scheduled"),
      v.literal("en_route"),
      v.literal("arrived"),
      v.literal("returned"),
      v.literal("cancelled"),
    ),
    checkedOutAt: v.optional(v.string()),
    arrivedAt: v.optional(v.string()),
    returnedAt: v.optional(v.string()),
    createdBy: v.id("users"),
  })
    .index("by_pickup", ["pickupTime"])
    .index("by_location_and_pickup", ["locationId", "pickupTime"])
    .index("by_lead_and_pickup", ["leadId", "pickupTime"])
    .index("by_driver_and_pickup", ["driverId", "pickupTime"])
    .index("by_appointment", ["appointmentId"]),

  // ── Dining ───────────────────────────────────────────────────────────────────

  dining_orders: defineTable({
    // Resident info (denormalized for kitchen display)
    leadId: v.id("leads"),
    residentName: v.string(),
    room: v.optional(v.string()),
    meal: v.union(
      v.literal("Breakfast"),
      v.literal("Lunch"),
      v.literal("Dinner"),
      v.literal("Snack"),
    ),
    // Dietary / allergy info (snapshot at time of order)
    allergies: v.optional(v.string()),
    dietPrefs: v.optional(v.string()),
    texture: v.optional(v.string()),
    fluidConsistency: v.optional(v.string()),
    // Selections
    entree: v.string(),
    sides: v.array(v.string()),
    beverage: v.optional(v.string()),
    soup: v.optional(v.string()),
    dessert: v.optional(v.string()),
    notes: v.optional(v.string()),
    // Staff
    cnaName: v.optional(v.string()),
    price: v.number(),
    guestMeals: v.optional(v.number()), // guests eating with the resident, billed per the price list
    // Status
    status: v.union(v.literal("pending"), v.literal("ready"), v.literal("delivered")),
    // For billing grouping (ISO month string e.g. "2026-07")
    billingMonth: v.string(),
    createdBy: v.id("users"),
  })
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"])
    .index("by_billing_month", ["billingMonth"]),

  dining_menus: defineTable({
    // day 0=Sun..6=Sat, meal = Breakfast/Lunch/Dinner
    dayOfWeek: v.number(),
    meal: v.union(
      v.literal("Breakfast"),
      v.literal("Lunch"),
      v.literal("Dinner"),
    ),
    items: v.array(v.object({
      name: v.string(),
      type: v.union(v.literal("entree"), v.literal("side"), v.literal("dessert")),
    })),
    updatedBy: v.optional(v.id("users")),
    updatedAt: v.optional(v.string()), // ISO; edits after a dietitian approval need re-approval
  })
    .index("by_day_meal", ["dayOfWeek", "meal"]),

  // Dietitian sign-off of the 3-week cycle menu (R432-270-21)
  menu_approvals: defineTable({
    cycleStart: v.string(), // YYYY-MM-DD, a Sunday: day 1 of week 1
    dietitianName: v.string(),
    credential: v.optional(v.string()),
    approvedOn: v.string(), // YYYY-MM-DD the dietitian signed
    approvedAt: v.string(), // ISO when recorded
    notes: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  }).index("by_approved_at", ["approvedAt"]),

  // Meals actually served in place of the planned menu, kept at least 3 months
  meal_substitutions: defineTable({
    locationId: v.id("locations"),
    date: v.string(), // YYYY-MM-DD
    meal: v.union(v.literal("Breakfast"), v.literal("Lunch"), v.literal("Dinner")),
    planned: v.string(),
    served: v.string(),
    reason: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  }).index("by_location_and_date", ["locationId", "date"]),

  // Quarterly dietitian consults for residents on therapeutic diets
  diet_consults: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    consultDate: v.string(), // YYYY-MM-DD
    dietitianName: v.string(),
    diet: v.string(), // diet at the time of the consult
    recommendations: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  })
    .index("by_lead_and_date", ["leadId", "consultDate"])
    .index("by_location_and_date", ["locationId", "consultDate"]),

  // Hot water temperature checks (105–120 °F, R432-270-24)
  water_temps: defineTable({
    locationId: v.id("locations"),
    readingAt: v.string(), // ISO
    area: v.string(),
    tempF: v.number(),
    inRange: v.boolean(),
    actionTaken: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  }).index("by_location_and_reading", ["locationId", "readingAt"]),

  // Administrator walk-through safety inspections
  safety_inspections: defineTable({
    locationId: v.id("locations"),
    inspectionDate: v.string(), // YYYY-MM-DD
    inspectorName: v.string(),
    results: v.array(v.object({ key: v.string(), ok: v.boolean(), note: v.optional(v.string()) })),
    followUp: v.optional(v.string()),
    recordedBy: v.id("users"),
  }).index("by_location_and_date", ["locationId", "inspectionDate"]),

  // Resident personal funds held by the community. Balance is denormalized from posted transactions.
  trust_accounts: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    balanceCents: v.number(),
    pendingCount: v.number(), // cash withdrawals waiting for a second staff signature
    openedOn: v.string(), // YYYY-MM-DD
    lastActivityOn: v.optional(v.string()),
  }).index("by_lead", ["leadId"]).index("by_location", ["locationId"]),

  trust_transactions: defineTable({
    accountId: v.id("trust_accounts"),
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    date: v.string(), // YYYY-MM-DD
    kind: v.union(v.literal("deposit"), v.literal("withdrawal")),
    method: v.union(v.literal("cash"), v.literal("check"), v.literal("other")),
    amountCents: v.number(),
    description: v.string(),
    status: v.union(v.literal("posted"), v.literal("pending"), v.literal("voided")),
    receiptStorageId: v.optional(v.id("_storage")),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
    witnessId: v.optional(v.id("users")),
    witnessName: v.optional(v.string()),
    witnessedAt: v.optional(v.string()),
    voidReason: v.optional(v.string()),
    voidedByName: v.optional(v.string()),
  }).index("by_account_and_date", ["accountId", "date"]).index("by_location_and_status", ["locationId", "status"]),

  dining_anytime: defineTable({
    category: v.union(
      v.literal("breakfast"),
      v.literal("lunchEntrees"),
      v.literal("sides"),
    ),
    items: v.array(v.string()),
    updatedBy: v.optional(v.id("users")),
  }).index("by_category", ["category"]),

  staff_shifts: defineTable({
    userId: v.id("users"),
    date: v.string(),           // ISO date "YYYY-MM-DD"
    startTime: v.string(),      // "HH:MM" 24h
    endTime: v.string(),        // "HH:MM" 24h
    role: v.optional(v.string()),
    notes: v.optional(v.string()),
    secureUnit: v.optional(v.boolean()), // working inside the memory care / secure unit
    createdBy: v.id("users"),
    // Admin let a not-yet-DACS-cleared employee work this shift under supervision
    supervisedOverride: v.optional(v.object({
      reason: v.string(),
      byId: v.id("users"),
      byName: v.string(),
      at: v.string(),
    })),
  })
    .index("by_user", ["userId"])
    .index("by_date", ["date"])
    .index("by_user_and_date", ["userId", "date"]),

  time_off_requests: defineTable({
    userId: v.id("users"),
    startDate: v.string(),        // "YYYY-MM-DD"
    endDate: v.string(),          // "YYYY-MM-DD"
    type: v.union(
      v.literal("vacation"),
      v.literal("sick"),
      v.literal("personal"),
      v.literal("bereavement"),
      v.literal("unpaid"),
      v.literal("other"),
    ),
    reason: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("denied"),
    ),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.string()),
    reviewNote: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_status", ["status"])
    .index("by_user_and_status", ["userId", "status"]),

  performance_notes: defineTable({
    subjectUserId: v.id("users"),  // who the note is about
    authorUserId: v.id("users"),   // who wrote it
    category: v.union(
      v.literal("commendation"),
      v.literal("coaching"),
      v.literal("warning"),
      v.literal("review"),
      v.literal("goal"),
      v.literal("other"),
    ),
    content: v.string(),
    isPrivate: v.boolean(),        // if true, only admin sees it
  })
    .index("by_subject", ["subjectUserId"])
    .index("by_author", ["authorUserId"]),

  performance_reviews: defineTable({
    subjectUserId: v.id("users"),
    reviewerId: v.optional(v.id("users")),   // who conducted it (set on completion)
    reviewType: v.union(
      v.literal("90_day"),
      v.literal("annual"),
    ),
    status: v.union(
      v.literal("scheduled"),
      v.literal("completed"),
    ),
    dueDate: v.string(),                     // ISO date — when review should be completed by
    completedDate: v.optional(v.string()),   // ISO date
    // Ratings 1-5 across core categories
    ratingAttendance: v.optional(v.number()),
    ratingQualityOfWork: v.optional(v.number()),
    ratingTeamwork: v.optional(v.number()),
    ratingCommunication: v.optional(v.number()),
    ratingResidentCare: v.optional(v.number()),
    ratingReliability: v.optional(v.number()),
    overallRating: v.optional(v.number()),   // 1-5
    strengths: v.optional(v.string()),
    areasForGrowth: v.optional(v.string()),
    goals: v.optional(v.string()),
    comments: v.optional(v.string()),
    employeeAcknowledgedAt: v.optional(v.string()),  // ISO — staff viewed/acked
    createdBy: v.id("users"),
  })
    .index("by_subject", ["subjectUserId"])
    .index("by_status", ["status"])
    .index("by_subject_and_status", ["subjectUserId", "status"]),

  ecp_exports: defineTable({
    leadId: v.id("leads"),
    exportedBy: v.id("users"),
    exportedAt: v.string(),       // ISO timestamp
    format: v.union(v.literal("json"), v.literal("csv")),
    notes: v.optional(v.string()),
  }).index("by_lead", ["leadId"]),

  announcements: defineTable({
    title: v.string(),
    body: v.string(),
    pinned: v.optional(v.boolean()),
    expiresAt: v.optional(v.string()),   // ISO date; null = never expires
    audience: v.optional(v.string()),    // "all" or a role name
    // Which location this announcement targets. Unset = visible to every location (company-wide).
    locationId: v.optional(v.id("locations")),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_pinned", ["pinned"])
    .index("by_created", ["createdBy"])
    .index("by_location", ["locationId"]),

  announcement_reads: defineTable({
    announcementId: v.id("announcements"),
    userId: v.id("users"),
    readAt: v.string(),
  })
    .index("by_announcement", ["announcementId"])
    .index("by_user", ["userId"])
    .index("by_user_and_announcement", ["userId", "announcementId"]),

  incidents: defineTable({
    leadId: v.optional(v.id("leads")),       // nullable for facility-wide incidents
    // Which location this incident belongs to. Derived from the lead's location when
    // leadId is set; otherwise set directly (staff use their own, corporate must choose).
    locationId: v.optional(v.id("locations")),
    residentName: v.optional(v.string()),     // denormalized for quick display
    incidentType: incidentTypeValidator,
    severity: v.union(
      v.literal("low"),
      v.literal("moderate"),
      v.literal("high"),
      v.literal("critical"),
    ),
    status: v.union(
      v.literal("open"),
      v.literal("under_review"),
      v.literal("closed"),
    ),
    incidentDate: v.string(),         // ISO date string
    incidentTime: v.optional(v.string()), // HH:MM
    location: v.optional(v.string()),
    description: v.string(),
    immediateAction: v.optional(v.string()),
    witnesses: v.optional(v.string()),
    injuryOccurred: v.optional(v.boolean()),
    injuryDescription: v.optional(v.string()),
    physicianNotified: v.optional(v.boolean()),
    familyNotified: v.optional(v.boolean()),
    followUpRequired: v.optional(v.boolean()),
    followUpNotes: v.optional(v.string()),
    resolvedAt: v.optional(v.string()),
    assignedTo: v.optional(v.id("users")),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
    // Investigation follow-up
    rootCauseCategory: v.optional(v.string()),
    rootCause: v.optional(v.string()),
    familyNotifiedAt: v.optional(v.string()),     // ISO timestamp
    familyNotifiedNote: v.optional(v.string()),   // who was contacted and how
    physicianNotifiedAt: v.optional(v.string()),
    physicianNotifiedNote: v.optional(v.string()),
    signedOffBy: v.optional(v.id("users")),
    signedOffAt: v.optional(v.string()),
    signOffNote: v.optional(v.string()),
    // Flagged as a significant change in condition (opens a change-log entry)
    significantChange: v.optional(v.boolean()),
    significantChangeId: v.optional(v.id("significant_changes")),
    // Suspected abuse / neglect / exploitation report (UCA 26B-6-205)
    apsReportNumber: v.optional(v.string()),
    apsReportedAt: v.optional(v.string()), // ISO
    apsReporterName: v.optional(v.string()),
    lawEnforcementAgency: v.optional(v.string()),
    lawEnforcementReportNumber: v.optional(v.string()),
  })
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"])
    .index("by_type", ["incidentType"])
    .index("by_type_and_date", ["incidentType", "incidentDate"])
    .index("by_location", ["locationId"])
    .index("by_location_and_date", ["locationId", "incidentDate"])
    .index("by_incident_date", ["incidentDate"]),

  // Administrator's quarterly review of every incident (R432-270-7)
  incident_reviews: defineTable({
    locationId: v.id("locations"),
    quarter: v.string(),                 // e.g. 2026-Q3
    totalIncidents: v.number(),
    medicationErrors: v.number(),
    findings: v.string(),
    correctiveActions: v.string(),
    signedById: v.id("users"),
    signedByName: v.string(),
    signedAt: v.string(),
  }).index("by_location_and_quarter", ["locationId", "quarter"]),

  // Quality assurance committee meetings, at least quarterly (R432-270-5)
  qa_meetings: defineTable({
    locationId: v.id("locations"),
    meetingDate: v.string(),             // YYYY-MM-DD
    quarter: v.string(),
    administratorName: v.string(),
    healthProfessionalName: v.string(),
    healthProfessionalTitle: v.optional(v.string()),
    otherAttendees: v.optional(v.string()),
    topics: v.string(),
    actionItems: v.optional(v.string()),
    recordedById: v.id("users"),
    recordedByName: v.string(),
  })
    .index("by_location_and_date", ["locationId", "meetingDate"])
    .index("by_location_and_quarter", ["locationId", "quarter"]),

  grievances: defineTable({
    locationId: v.id("locations"),
    leadId: v.optional(v.id("leads")),
    residentName: v.optional(v.string()),
    filedByName: v.string(),
    filedByRelation: v.union(v.literal("resident"), v.literal("family"), v.literal("staff"), v.literal("other")),
    receivedDate: v.string(),            // YYYY-MM-DD
    category: v.union(
      v.literal("care"), v.literal("staff"), v.literal("dining"), v.literal("housekeeping"),
      v.literal("billing"), v.literal("rights"), v.literal("safety"), v.literal("other"),
    ),
    description: v.string(),
    status: v.union(v.literal("open"), v.literal("investigating"), v.literal("resolved")),
    resolution: v.optional(v.string()),
    resolvedAt: v.optional(v.string()),
    resolvedByName: v.optional(v.string()),
    createdById: v.id("users"),
    createdByName: v.string(),
  })
    .index("by_location_and_received", ["locationId", "receivedDate"])
    .index("by_location_and_status", ["locationId", "status"]),

  // 30-day transfer/discharge notices (R432-270-11)
  discharge_notices: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    residentName: v.string(),
    reason: v.union(
      v.literal("needs_not_met"), v.literal("health_safety"), v.literal("nonpayment"), v.literal("rules_violation"),
      v.literal("facility_closure"), v.literal("resident_choice"), v.literal("other"),
    ),
    reasonDetails: v.string(),
    noticeDate: v.string(),              // YYYY-MM-DD the notice was delivered
    effectiveDate: v.string(),           // YYYY-MM-DD planned move date
    shortNoticeReason: v.optional(v.union(v.literal("urgent_medical"), v.literal("under_30_days"), v.literal("safety_risk"))),
    destination: v.optional(v.string()),
    deliveryMethod: v.union(v.literal("hand"), v.literal("certified_mail")),
    deliveredTo: v.string(),             // resident and/or responsible person
    certifiedMailNumber: v.optional(v.string()),
    ombudsmanContact: v.string(),
    ombudsmanSentAt: v.optional(v.string()),   // ISO
    ombudsmanMethod: v.optional(v.union(v.literal("email"), v.literal("fax"))),
    conferenceRequestedDate: v.optional(v.string()),
    conferenceHeldDate: v.optional(v.string()),
    conferenceNotes: v.optional(v.string()),
    transitionPrepDone: v.optional(v.boolean()),
    transitionNotes: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("completed"), v.literal("rescinded")),
    createdById: v.id("users"),
    createdByName: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"]),

  // Corrective actions from an incident investigation
  // Dated investigation notes for an incident (abuse / neglect investigations)
  incident_investigation_notes: defineTable({
    incidentId: v.id("incidents"),
    locationId: v.optional(v.id("locations")),
    loggedAt: v.string(), // ISO
    note: v.string(),
    authorId: v.id("users"),
    authorName: v.string(),
  }).index("by_incident_and_logged", ["incidentId", "loggedAt"]),

  incidentActions: defineTable({
    incidentId: v.id("incidents"),
    locationId: v.optional(v.id("locations")),
    description: v.string(),
    ownerId: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),     // YYYY-MM-DD
    done: v.boolean(),
    completedAt: v.optional(v.string()),
    completedBy: v.optional(v.id("users")),
    createdBy: v.id("users"),
  }).index("by_incident", ["incidentId"]),

  assessments: defineTable({
    leadId: v.id("leads"),
    assessmentType: v.union(
      v.literal("adl"),          // Activities of Daily Living
      v.literal("fall_risk"),    // Fall Risk Assessment
      v.literal("cognitive"),    // Cognitive Status (e.g. MMSE)
      v.literal("pain"),         // Pain Assessment
      v.literal("nutrition"),    // Nutritional Assessment
      v.literal("general"),      // General / intake assessment
    ),
    status: v.union(
      v.literal("pending"),
      v.literal("in_progress"),
      v.literal("completed"),
    ),
    assignedTo: v.optional(v.id("users")),
    scheduledDate: v.optional(v.string()),  // ISO date
    completedDate: v.optional(v.string()),  // ISO date

    // ADL scores (1=independent, 2=supervision, 3=limited assist, 4=extensive assist, 5=total depend)
    adlBathing: v.optional(v.number()),
    adlDressing: v.optional(v.number()),
    adlToileting: v.optional(v.number()),
    adlTransferring: v.optional(v.number()),
    adlContinence: v.optional(v.number()),
    adlFeeding: v.optional(v.number()),

    // Fall risk
    fallRiskScore: v.optional(v.number()),  // 0-45 Morse scale
    fallRiskLevel: v.optional(v.union(v.literal("low"), v.literal("moderate"), v.literal("high"))),
    fallHistoryPrior: v.optional(v.boolean()),
    fallAidsUsed: v.optional(v.string()),

    // Cognitive (MMSE 0-30)
    cognitiveScore: v.optional(v.number()),
    cognitiveLevel: v.optional(v.union(v.literal("normal"), v.literal("mild"), v.literal("moderate"), v.literal("severe"))),

    // Pain (0-10 NRS)
    painScore: v.optional(v.number()),
    painLocation: v.optional(v.string()),
    painFrequency: v.optional(v.string()),

    // Nutrition
    nutritionWeight: v.optional(v.number()),      // lbs
    nutritionBmi: v.optional(v.number()),
    nutritionRisk: v.optional(v.union(v.literal("low"), v.literal("medium"), v.literal("high"))),

    // General notes
    notes: v.optional(v.string()),
    recommendations: v.optional(v.string()),

    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_assigned", ["assignedTo"])
    .index("by_status", ["status"]),

  // Utah Type I/II resident assessment (R432-270-3(3), -12). Keys of the records come from
  // convex/stateAssessmentLogic.ts. Signed rows are locked.
  state_assessments: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    assessmentType: v.union(v.literal("initial"), v.literal("six_month"), v.literal("significant_change")),
    assessmentDate: v.string(), // YYYY-MM-DD
    status: v.union(v.literal("draft"), v.literal("signed")),
    levels: v.record(v.string(), v.union(v.literal("independent"), v.literal("assistance"), v.literal("dependent"))),
    narratives: v.record(v.string(), v.string()),
    continence: v.optional(v.union(v.literal("bowel_bladder"), v.literal("bowel_only"), v.literal("bladder_only"), v.literal("neither"))),
    medicationLevel: v.optional(v.union(v.literal("self_administer"), v.literal("self_direct"), v.literal("family"), v.literal("staff"), v.literal("agency"))),
    familyWaiverOnFile: v.optional(v.boolean()),
    nursingTasks: v.record(v.string(), v.union(
      v.literal("not_applicable"), v.literal("resident"), v.literal("family"),
      v.literal("facility_nurse"), v.literal("home_health"), v.literal("hospice"),
    )),
    sideRail: v.optional(v.union(v.literal("none"), v.literal("half_rail"), v.literal("bed_cane"))),
    sideRailCognitiveOk: v.optional(v.boolean()),
    sideRailEntrapmentChecked: v.optional(v.boolean()),
    weightLbs: v.optional(v.number()),
    criteria: v.optional(v.union(v.literal("type_i"), v.literal("type_ii"))),
    // Signature by a licensed health care professional (R432-270-12(2)-(3))
    signerName: v.optional(v.string()),
    signerCredential: v.optional(v.union(v.literal("RN"), v.literal("APRN"), v.literal("PA"), v.literal("MD"))),
    signedAt: v.optional(v.string()), // ISO timestamp
    signedBy: v.optional(v.id("users")),
    // Signer attests the resident meets DLBC admission and level-of-care criteria
    dlbcAttest: v.optional(v.boolean()),
    nextDueDate: v.optional(v.string()), // YYYY-MM-DD, set at signing
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead_and_date", ["leadId", "assessmentDate"]),

  // Utah service plan (R432-270-13). Signed plans are locked; each revision is a new row.
  service_plans: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    planDate: v.string(), // YYYY-MM-DD
    status: v.union(v.literal("draft"), v.literal("signed")),
    // Bounded to MAX_PLAN_ITEMS by the mutations
    items: v.array(v.object({
      key: v.string(),
      service: v.string(),
      provider: v.string(),
      method: v.string(),
      frequency: v.string(),
      changeReason: v.optional(v.string()),
      discontinued: v.optional(v.boolean()),
    })),
    coordinatorName: v.optional(v.string()),
    signedAt: v.optional(v.string()), // ISO timestamp
    signedBy: v.optional(v.id("users")),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead_and_date", ["leadId", "planDate"]),

  // Significant change log with the 24-hour responsible-party notice
  significant_changes: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    observedAt: v.string(),   // ISO timestamp
    observedDate: v.string(), // YYYY-MM-DD in the community's local time, for follow-up checks
    change: v.string(),
    intervention: v.string(),
    staffName: v.string(),
    staffPosition: v.string(),
    reportedBy: v.id("users"),
    notifiedAt: v.optional(v.string()),
    notifiedName: v.optional(v.string()),
    notifiedMethod: v.optional(v.union(v.literal("phone"), v.literal("in_person"), v.literal("email"), v.literal("text"))),
    notifiedBy: v.optional(v.id("users")),
    rnName: v.optional(v.string()),
    rnSignedAt: v.optional(v.string()),
    rnSignedBy: v.optional(v.id("users")),
    // Where the change was flagged from (unset = logged by hand on the change log)
    source: v.optional(v.union(v.literal("incident"), v.literal("vitals"), v.literal("care_chart"))),
    sourceId: v.optional(v.string()),
    taskId: v.optional(v.id("tasks")), // reassessment task opened with it
  })
    .index("by_lead_and_observed", ["leadId", "observedAt"]),

  // Medication changes entered by non-nurse staff, co-signed by a nurse within 72 hours
  med_cosigns: defineTable({
    medicationId: v.id("medications"),
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    action: v.union(v.literal("added"), v.literal("changed"), v.literal("discontinued"), v.literal("restarted")),
    medName: v.string(),
    summary: v.string(),
    enteredAt: v.string(),
    enteredBy: v.id("users"),
    enteredByName: v.string(),
    status: v.union(v.literal("pending"), v.literal("signed")),
    signedAt: v.optional(v.string()),
    signedBy: v.optional(v.id("users")),
    signerName: v.optional(v.string()),
    signNote: v.optional(v.string()),
  })
    .index("by_status_and_entered", ["status", "enteredAt"])
    .index("by_lead_and_entered", ["leadId", "enteredAt"]),

  // 6-month medication regimen review by an RN or pharmacist
  med_reviews: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    reviewDate: v.string(), // YYYY-MM-DD
    reviewerName: v.string(),
    reviewerCredential: v.union(v.literal("rn"), v.literal("pharmacist")),
    medCount: v.number(),
    findings: v.string(),
    recommendations: v.optional(v.string()),
    physicianNotified: v.boolean(),
    createdBy: v.id("users"),
  })
    .index("by_lead_and_date", ["leadId", "reviewDate"]),

  // AI medication pass reviews by the EMAR Clinical Review Agent, one row per run
  emar_ai_reviews: defineTable({
    locationId: v.id("locations"),
    requestedBy: v.id("users"),       // the signed-in staff member the run is for
    trigger: v.union(v.literal("manual"), v.literal("scheduled")),
    reviewDate: v.string(),           // YYYY-MM-DD community day the review ends on
    status: v.union(
      v.literal("queued"), v.literal("running"), v.literal("completed"),
      v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    doseCount: v.number(),
    runId: v.optional(v.string()),
    threadId: v.optional(v.string()),
    summary: v.union(v.string(), v.null()),  // the agent's markdown reply
    errorCode: v.union(v.string(), v.null()),
    createdAt: v.string(),            // ISO 8601 UTC
    finishedAt: v.optional(v.string()),
  })
    .index("by_run", ["runId"])
    .index("by_location_and_created", ["locationId", "createdAt"]),

  // Communities with the daily AI review turned on; each run is for the staff member who turned it on
  emar_ai_review_schedules: defineTable({
    locationId: v.id("locations"),
    ownerId: v.id("users"),
    enabledAt: v.string(),
  }).index("by_location", ["locationId"]),

  // Medication refrigerator temperature log (36–46 °F)
  fridge_temps: defineTable({
    locationId: v.id("locations"),
    fridgeName: v.string(),
    readingAt: v.string(), // ISO timestamp
    tempF: v.number(),
    inRange: v.boolean(),
    actionTaken: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  })
    .index("by_location_and_reading", ["locationId", "readingAt"]),

  // What happened to each medication when a resident left
  med_dispositions: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    medicationId: v.optional(v.id("medications")),
    medName: v.string(),
    quantity: v.string(),
    disposition: v.union(
      v.literal("sent_with_resident"),
      v.literal("returned_to_family"),
      v.literal("returned_to_pharmacy"),
      v.literal("destroyed"),
    ),
    receivedBy: v.optional(v.string()),
    witnessName: v.optional(v.string()),
    notes: v.optional(v.string()),
    recordedAt: v.string(),
    recordedBy: v.id("users"),
    recordedByName: v.string(),
  })
    .index("by_lead", ["leadId"]),

  rooms: defineTable({
    roomNumber: v.string(),       // e.g. "101", "202A"
    wing: v.optional(v.string()), // e.g. "North", "South", "Memory Care"
    floor: v.optional(v.string()),
    roomType: v.union(
      v.literal("private"),
      v.literal("semi_private"),
      v.literal("studio"),
      v.literal("one_bedroom"),
    ),
    // Current occupancy
    status: v.union(
      v.literal("available"),
      v.literal("occupied"),
      v.literal("reserved"),
      v.literal("maintenance"),
    ),
    currentLeadId: v.optional(v.id("leads")),  // resident currently in the room
    notes: v.optional(v.string()),
    updatedBy: v.optional(v.id("users")),
    // Apartment board (milestone-77). "reserved" is shown as On hold, "maintenance" as Turnover.
    locationId: v.optional(v.id("locations")),
    holdLeadId: v.optional(v.id("leads")),     // prospect the apartment is held for
    holdUntil: v.optional(v.string()),         // YYYY-MM-DD
    turnoverSince: v.optional(v.string()),     // YYYY-MM-DD the turnover started
    readyOn: v.optional(v.string()),           // YYYY-MM-DD expected ready date
    statusChangedOn: v.optional(v.string()),   // YYYY-MM-DD
    // Move-out notice from the current resident (occupied apartments only)
    noticeGivenOn: v.optional(v.string()),     // YYYY-MM-DD
    plannedMoveOut: v.optional(v.string()),    // YYYY-MM-DD
  })
    .index("by_status", ["status"])
    .index("by_wing", ["wing"])
    .index("by_room_number", ["roomNumber"])
    .index("by_location", ["locationId"])
    .index("by_current_lead", ["currentLeadId"]),

  // Prioritized waitlist of pipeline leads per community
  waitlist_entries: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    status: v.union(v.literal("active"), v.literal("offered"), v.literal("placed"), v.literal("removed")),
    rank: v.number(), // lower = higher priority
    roomTypes: v.array(v.string()), // empty = any
    wings: v.array(v.string()),     // empty = any
    desiredBy: v.optional(v.string()), // YYYY-MM-DD
    notes: v.optional(v.string()),
    addedOn: v.string(), // YYYY-MM-DD
    depositCents: v.optional(v.number()),
    depositPaidOn: v.optional(v.string()),
    depositRefundedOn: v.optional(v.string()),
    offeredRoomId: v.optional(v.id("rooms")),
    offeredAt: v.optional(v.string()), // ISO
    // Last "apartment offered" email sent for the current offer
    offerEmailSentAt: v.optional(v.string()), // ISO
    offerEmailTo: v.optional(v.string()),
    removedReason: v.optional(v.string()),
    closedOn: v.optional(v.string()), // YYYY-MM-DD placed or removed, for time-to-placement
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_lead", ["leadId"]),

  onboarding_checklists: defineTable({
    leadId: v.id("leads"),

    // Phase 2: Room Setup
    roomAssigned: v.optional(v.boolean()),
    roomInspected: v.optional(v.boolean()),
    internetSetup: v.optional(v.boolean()),
    tvMountDone: v.optional(v.boolean()),
    phoneMountDone: v.optional(v.boolean()),
    roomKeyProvided: v.optional(v.boolean()),
    roomSetupNotes: v.optional(v.string()),

    // Phase 3: Department Introductions
    nursingBriefed: v.optional(v.boolean()),
    cnaBriefed: v.optional(v.boolean()),
    diningBriefed: v.optional(v.boolean()),
    activitiesBriefed: v.optional(v.boolean()),
    housekeepingBriefed: v.optional(v.boolean()),
    driverBriefed: v.optional(v.boolean()),
    medTechBriefed: v.optional(v.boolean()),
    deptIntroNotes: v.optional(v.string()),

    // Phase 4: First Week Follow-ups
    day1Checkin: v.optional(v.boolean()),
    day1Notes: v.optional(v.string()),
    day3Checkin: v.optional(v.boolean()),
    day3Notes: v.optional(v.string()),
    day7Checkin: v.optional(v.boolean()),
    day7Notes: v.optional(v.string()),

    // Overall completion
    completedAt: v.optional(v.string()),
    updatedBy: v.optional(v.id("users")),
  }).index("by_lead", ["leadId"]),

  // ─── Move-In Tracking (deposit + room assignment) ────────────────────────────
  move_in_tracking: defineTable({
    leadId: v.id("leads"),
    depositAmount: v.optional(v.number()),
    depositStatus: v.optional(v.union(
      v.literal("pending"),
      v.literal("received"),
      v.literal("applied"),
      v.literal("returned"),
    )),
    depositReceivedDate: v.optional(v.string()),  // ISO date
    depositNotes: v.optional(v.string()),
    roomNumber: v.optional(v.string()),           // mirrors leads.unitNumber, kept in sync
    moveInDate: v.optional(v.string()),           // ISO date
    updatedBy: v.optional(v.id("users")),
  }).index("by_lead", ["leadId"]),

  // ─── Care Plans ───────────────────────────────────────────────────────────────
  care_plans: defineTable({
    leadId: v.id("leads"),
    category: v.union(
      v.literal("mobility"),
      v.literal("nutrition"),
      v.literal("cognitive"),
      v.literal("social"),
      v.literal("safety"),
      v.literal("personal_care"),
      v.literal("pain"),
      v.literal("other"),
    ),
    goal: v.string(),                    // e.g. "Resident will ambulate 50 ft with walker"
    status: v.union(
      v.literal("active"),
      v.literal("met"),
      v.literal("discontinued"),
    ),
    reviewDate: v.optional(v.string()),  // ISO date — when to re-evaluate
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_status", ["leadId", "status"]),

  care_plan_interventions: defineTable({
    planId: v.id("care_plans"),
    leadId: v.id("leads"),              // denormalized for easy querying
    description: v.string(),            // e.g. "Assist with ambulation twice daily"
    frequency: v.optional(v.string()),  // e.g. "Daily", "BID", "PRN"
    assignedRole: v.optional(v.string()), // e.g. "CNA", "Nurse"
    isCompleted: v.boolean(),
    completedAt: v.optional(v.string()),
    completedBy: v.optional(v.id("users")),
    order: v.number(),                  // display sort order
    createdBy: v.id("users"),
  })
    .index("by_plan", ["planId"])
    .index("by_lead", ["leadId"]),

  // ─── Vitals ──────────────────────────────────────────────────────────────────
  vitals: defineTable({
    leadId: v.id("leads"),
    recordedAt: v.string(),         // ISO 8601 UTC timestamp
    recordedBy: v.id("users"),
    recordedByName: v.optional(v.string()), // denormalized for quick display

    // Measurements (all optional — log only what was checked)
    weight: v.optional(v.number()),       // lbs
    systolic: v.optional(v.number()),     // mmHg
    diastolic: v.optional(v.number()),    // mmHg
    pulse: v.optional(v.number()),        // bpm
    oxygenSat: v.optional(v.number()),    // % SpO2
    glucose: v.optional(v.number()),      // mg/dL
    temperature: v.optional(v.number()),  // °F

    position: v.optional(v.union(
      v.literal("sitting"),
      v.literal("standing"),
      v.literal("lying"),
    )),
    notes: v.optional(v.string()),
    sourceImportId: v.optional(v.id("chart_imports")), // read from a received document
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_recorded", ["leadId", "recordedAt"]),

  // ─── Supply inventory ─────────────────────────────────────────────────────────
  // One row per item per community; onHand is the latest count (or adjusted by receiving)
  supply_items: defineTable({
    locationId: v.id("locations"),
    name: v.string(),
    category: v.union(
      v.literal("incontinence"),
      v.literal("medical"),
      v.literal("housekeeping"),
      v.literal("kitchen"),
      v.literal("other"),
    ),
    unit: v.string(),                    // "box", "case", "pack"
    parLevel: v.number(),
    packSize: v.optional(v.number()),    // order in multiples of this
    vendorName: v.optional(v.string()),  // supplier, e.g. "McKesson"; groups the reorder list
    vendorItemNumber: v.optional(v.string()),
    unitCost: v.optional(v.number()),    // dollars per unit
    onHand: v.number(),
    lastCountedAt: v.optional(v.string()), // ISO UTC
    lastCountedBy: v.optional(v.id("users")),
    isActive: v.boolean(),
  }).index("by_location_and_active", ["locationId", "isActive"]),

  // History of counts and deliveries, for usage review
  supply_movements: defineTable({
    itemId: v.id("supply_items"),
    locationId: v.id("locations"),
    kind: v.union(v.literal("count"), v.literal("received")),
    quantity: v.number(),   // count: new on-hand; received: amount added
    before: v.number(),
    after: v.number(),
    byUser: v.id("users"),
    at: v.string(),         // ISO UTC
    note: v.optional(v.string()),
  }).index("by_item_and_at", ["itemId", "at"]),

  // ── Staff time clock ────────────────────────────────────────────────────────
  // One row per clock-in. Breaks are capped (MAX_BREAKS) so the array stays small.
  time_punches: defineTable({
    userId: v.id("users"),
    locationId: v.id("locations"),
    workDate: v.string(),             // YYYY-MM-DD local day the punch started
    clockInAt: v.string(),            // ISO UTC
    clockOutAt: v.optional(v.string()),
    breaks: v.array(v.object({ startAt: v.string(), endAt: v.optional(v.string()) })),
    manualBreakMinutes: v.optional(v.number()), // manager override of break time
    shiftId: v.optional(v.id("staff_shifts")),
    scheduledStartAt: v.optional(v.string()),
    scheduledEndAt: v.optional(v.string()),
    note: v.optional(v.string()),
    source: v.union(v.literal("self"), v.literal("manager")),
    editedBy: v.optional(v.id("users")),
    editedAt: v.optional(v.string()),
    editReason: v.optional(v.string()),
  })
    .index("by_user_and_clock_in", ["userId", "clockInAt"])
    .index("by_user_and_work_date", ["userId", "workDate"])
    .index("by_location_and_work_date", ["locationId", "workDate"]),

  // Manager sign-off on one staff member's pay period
  timesheet_approvals: defineTable({
    userId: v.id("users"),
    locationId: v.id("locations"),
    periodStart: v.string(),          // YYYY-MM-DD
    approvedBy: v.id("users"),
    approvedAt: v.string(),           // ISO UTC
    approvedMinutes: v.number(),      // total at approval, to spot later changes
  })
    .index("by_user_and_period", ["userId", "periodStart"])
    .index("by_location_and_period", ["locationId", "periodStart"]),

  // ── Staff training records (R432-270-8) ─────────────────────────────────────
  // One training session; who attended lives in training_attendees
  training_sessions: defineTable({
    locationId: v.id("locations"),
    kind: v.union(v.literal("orientation"), v.literal("one_on_one"), v.literal("inservice"), v.literal("competency"), v.literal("admin_ce")),
    date: v.string(),                         // YYYY-MM-DD
    title: v.string(),                        // "Specific training activity" on the state form
    hours: v.optional(v.number()),
    topics: v.array(v.string()),              // INSERVICE_TOPICS keys
    competencies: v.array(v.string()),        // CORE_COMPETENCIES keys
    orientationItems: v.array(v.string()),    // ORIENTATION_ITEMS keys
    trainerName: v.string(),
    method: v.optional(v.string()),           // in person, online, self-study
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    // Set when the record came from a scanned sign-in sheet or certificate
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
  })
    .index("by_location_and_date", ["locationId", "date"]),

  training_attendees: defineTable({
    sessionId: v.id("training_sessions"),
    userId: v.id("users"),
    locationId: v.id("locations"),
    // Denormalized from the session so a staff record reads one index
    kind: v.union(v.literal("orientation"), v.literal("one_on_one"), v.literal("inservice"), v.literal("competency"), v.literal("admin_ce")),
    date: v.string(),
    employeeSignedAt: v.optional(v.string()),   // ISO UTC
    employeeSignature: v.optional(v.string()),  // typed full name
    supervisorSignedAt: v.optional(v.string()),
    supervisorId: v.optional(v.id("users")),
    supervisorName: v.optional(v.string()),
  })
    .index("by_session", ["sessionId"])
    .index("by_user_and_date", ["userId", "date"])
    .index("by_location_and_date", ["locationId", "date"]),

  // R432-270-8(15): health inventory completed at hire
  employee_health_evals: defineTable({
    userId: v.id("users"),
    completedDate: v.string(),                // YYYY-MM-DD
    allergies: v.array(v.string()),
    immunizations: v.array(v.object({ disease: v.string(), hadDisease: v.boolean(), vaccinated: v.boolean(), date: v.optional(v.string()) })),
    tbPositiveDate: v.optional(v.string()),
    chestXrayDate: v.optional(v.string()),
    chestXrayResult: v.optional(v.string()),
    restrictions: v.optional(v.string()),     // conditions that may limit duties
    fitForDuty: v.boolean(),
    employeeSignature: v.string(),
    recordedBy: v.id("users"),
  })
    .index("by_user", ["userId"]),

  // Recurring reassessment and service plan review due dates (one row per resident per kind)
  resident_reviews: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    kind: v.union(v.literal("reassessment"), v.literal("service_plan")),
    dueDate: v.string(),                       // YYYY-MM-DD
    intervalDays: v.number(),                  // next due = completed + interval
    lastCompletedDate: v.optional(v.string()), // YYYY-MM-DD
    lastCompletedBy: v.optional(v.id("users")),
    updatedBy: v.id("users"),
  })
    .index("by_lead_and_kind", ["leadId", "kind"]),

  audit_logs: defineTable({
    // Who performed the action
    userId: v.optional(v.id("users")),
    userName: v.optional(v.string()),   // denormalized for display when user is deleted
    userEmail: v.optional(v.string()),

    // What happened
    action: v.string(),                 // e.g. "lead.update", "document.status_changed", "sign_request.sent"
    resourceType: v.string(),           // "lead", "document", "sign_request", "billing", "incident", "work_order", "settings", "user"
    resourceId: v.optional(v.string()), // ID of the record that changed
    resourceLabel: v.optional(v.string()), // human-readable label, e.g. resident name

    // What changed
    before: v.optional(v.string()),     // JSON of old values
    after: v.optional(v.string()),      // JSON of new values
    description: v.string(),            // human-readable summary

    // Context
    leadId: v.optional(v.id("leads")),  // for records tied to a resident
    // Entries a reviewer must look at first (e.g. DACS supervised onboarding overrides)
    priority: v.optional(v.literal("high")),
    // Where it came from: the browser and device the person used (Convex functions can't see an IP address)
    device: v.optional(v.string()),
  })
    .index("by_resource", ["resourceType", "resourceId"])
    .index("by_lead", ["leadId"])
    .index("by_user", ["userId"])
    .index("by_action", ["action"]),

  // Quick-unlock PIN for the shared-station lock screen. Only a salted hash is kept.
  staff_pins: defineTable({
    userId: v.id("users"),
    pinHash: v.string(),
    salt: v.string(),
    failedAttempts: v.number(),
    updatedAt: v.string(), // ISO 8601 UTC
  }).index("by_user", ["userId"]),

  // Authenticator-app (TOTP) enrollment, one per staff member. There is no "off" switch:
  // an admin can only reset someone else's, which makes them enroll again.
  staff_mfa: defineTable({
    userId: v.id("users"),
    secret: v.string(),                       // base32 TOTP secret
    confirmedAt: v.optional(v.number()),      // set once the first code is entered
    lastUsedStep: v.optional(v.number()),     // last accepted 30-second step, so a code can't be reused
  }).index("by_user", ["userId"]),

  // One signed-in browser. The server decides from this row whether resident data may be read:
  // MFA passed, not locked, active in the last 10 minutes, and under 12 hours old.
  staff_sessions: defineTable({
    userId: v.id("users"),
    startedAt: v.number(),
    lastActivityAt: v.number(),
    mfaVerifiedAt: v.optional(v.number()),
    lockedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    endReason: v.optional(v.string()),        // sign_out | expired | pin_failures | mfa_failures | mfa_reset
    mfaFailures: v.optional(v.number()),      // wrong authenticator codes in this session
    device: v.optional(v.string()),           // browser + device label shown in the audit log
  }).index("by_user", ["userId"]),

  // Highly sensitive resident identifiers, kept out of `leads` so no list or profile query ever sends them
  resident_identifiers: defineTable({
    leadId: v.id("leads"),
    ssn: v.string(), // ###-##-####
    updatedAt: v.string(),
    updatedBy: v.id("users"),
  }).index("by_lead", ["leadId"]),

  // Emergency ("break-glass") access to a resident record the person normally can't open
  break_glass_grants: defineTable({
    userId: v.id("users"),
    userName: v.string(),
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    reason: v.string(),
    grantedAt: v.string(), // ISO 8601 UTC
    expiresAt: v.string(), // ISO 8601 UTC
  })
    .index("by_user_and_lead", ["userId", "leadId"])
    .index("by_lead", ["leadId"]),

  family_access: defineTable({
    leadId: v.id("leads"),
    // The family member's Hercules Auth token identifier (set when they first log in)
    tokenIdentifier: v.optional(v.string()),
    // Invite info
    inviteEmail: v.string(),       // email used to invite / identify this family member
    name: v.string(),
    relationship: v.optional(v.string()), // "daughter", "son", "spouse", etc.
    accessLevel: v.union(v.literal("view"), v.literal("view_documents")), // view_documents = see doc status too
    // Billing is opt-in per family member: they see statements and can pay online
    billingAccess: v.optional(v.boolean()),
    commerceCustomerId: v.optional(v.string()),
    active: v.boolean(),
    lastAccessAt: v.optional(v.string()),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["inviteEmail"]),

  tasks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("todo"),
      v.literal("in_progress"),
      v.literal("done"),
      v.literal("cancelled"),
    ),
    priority: v.union(
      v.literal("low"),
      v.literal("normal"),
      v.literal("urgent"),
    ),
    dueDate: v.optional(v.string()),      // ISO date string
    assignedTo: v.optional(v.id("users")), // null = unassigned
    leadId: v.optional(v.id("leads")),    // optional resident link
    completedAt: v.optional(v.string()),
    createdBy: v.id("users"),
    // Recurrence: if set, completing this task schedules a fresh copy
    recurrence: v.optional(v.union(v.literal("daily"), v.literal("weekly"), v.literal("monthly"))),
  })
    .index("by_assigned", ["assignedTo"])
    .index("by_lead", ["leadId"])
    .index("by_status", ["status"]),

  task_comments: defineTable({
    taskId: v.id("tasks"),
    authorId: v.id("users"),
    body: v.string(),
  })
    .index("by_task", ["taskId"]),

  shift_swap_requests: defineTable({
    shiftId: v.id("staff_shifts"),
    requestedBy: v.id("users"),           // the staff member who owns the shift
    reason: v.optional(v.string()),
    type: v.union(v.literal("coverage"), v.literal("swap")), // coverage = give away; swap = trade
    status: v.union(
      v.literal("open"),
      v.literal("claimed"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("cancelled"),
    ),
    claimedBy: v.optional(v.id("users")), // staff member who picked it up
    claimedAt: v.optional(v.string()),
    reviewedBy: v.optional(v.id("users")), // admin who approved/denied
    reviewedAt: v.optional(v.string()),
    reviewNote: v.optional(v.string()),
  })
    .index("by_shift", ["shiftId"])
    .index("by_status", ["status"])
    .index("by_requested_by", ["requestedBy"]),

  welcome_prep: defineTable({
    leadId: v.id("leads"),
    // Chalk sign
    chalkNameConfirmed: v.optional(v.boolean()),
    // Shirt
    shirtReady: v.optional(v.boolean()),
    // Welcome basket items (checked off individually)
    basketSnacks: v.optional(v.boolean()),
    basketToiletries: v.optional(v.boolean()),
    basketCard: v.optional(v.boolean()),
    basketFlowers: v.optional(v.boolean()),
    basketCustomItem: v.optional(v.string()),  // freeform custom item label
    basketCustomDone: v.optional(v.boolean()),
    // Welcome folder documents
    folderResidentHandbook: v.optional(v.boolean()),
    folderEmergencyContacts: v.optional(v.boolean()),
    folderActivitiesCalendar: v.optional(v.boolean()),
    folderDiningMenu: v.optional(v.boolean()),
    folderWifiInfo: v.optional(v.boolean()),
    // Notes for front desk
    notes: v.optional(v.string()),
    updatedBy: v.optional(v.id("users")),
  }).index("by_lead", ["leadId"]),

  // ─── Custom Forms ────────────────────────────────────────────────────────────
  custom_forms: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    category: v.union(
      v.literal("intake"),
      v.literal("assessment"),
      v.literal("satisfaction"),
      v.literal("incident"),
      v.literal("other"),
    ),
    // Ordered list of field definitions (stored as JSON string)
    fields: v.string(), // JSON: FormField[]
    isActive: v.boolean(),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_active", ["isActive"])
    .index("by_category", ["category"]),

  form_submissions: defineTable({
    formId: v.id("custom_forms"),
    leadId: v.optional(v.id("leads")),   // resident the form is for (optional)
    // Answers stored as JSON: Record<fieldId, string | string[] | boolean>
    answers: v.string(),
    submittedBy: v.id("users"),
    submittedAt: v.string(),
    notes: v.optional(v.string()),
  })
    .index("by_form", ["formId"])
    .index("by_lead", ["leadId"])
    .index("by_form_and_lead", ["formId", "leadId"]),

  // ─── Community Activities & Events ───────────────────────────────────────────
  community_events: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    eventType: v.union(
      v.literal("activity"),
      v.literal("outing"),
      v.literal("entertainment"),
      v.literal("therapy"),
      v.literal("exercise"),
      v.literal("dining"),
      v.literal("social"),
      v.literal("educational"),
      v.literal("other"),
    ),
    startTime: v.string(),   // ISO 8601 UTC
    endTime: v.string(),
    location: v.optional(v.string()),
    maxCapacity: v.optional(v.number()),
    isRecurring: v.optional(v.boolean()),
    recurrenceRule: v.optional(v.string()), // simple text e.g. "Weekly on Mondays"
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
    cancelledAt: v.optional(v.string()),
  })
    .index("by_start", ["startTime"]),

  // Resident enrollment in community events
  event_enrollments: defineTable({
    eventId: v.id("community_events"),
    leadId: v.id("leads"),
    status: v.union(
      v.literal("enrolled"),
      v.literal("attended"),
      v.literal("absent"),
      v.literal("cancelled"),
    ),
    notes: v.optional(v.string()),
    enrolledBy: v.id("users"),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_event", ["eventId"])
    .index("by_lead", ["leadId"])
    .index("by_event_and_lead", ["eventId", "leadId"]),

  // ─── Family Updates ──────────────────────────────────────────────────────────
  // Staff posts brief updates visible to family in the portal
  family_updates: defineTable({
    leadId: v.id("leads"),
    content: v.string(),
    category: v.union(
      v.literal("general"),
      v.literal("health"),
      v.literal("activity"),
      v.literal("milestone"),
      v.literal("reminder"),
    ),
    visibleToFamily: v.boolean(),
    postedBy: v.id("users"),
    posterName: v.string(), // denormalized
    editedAt: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
  })
    .index("by_lead", ["leadId"])
    .index("by_lead_and_visible", ["leadId", "visibleToFamily"]),

  // Weekly family summaries written by the Family Portal Agent (convex/familyDigests.ts)
  family_digests: defineTable({
    leadId: v.id("leads"),
    // null when Hercules refused to start the run
    runId: v.union(v.string(), v.null()),
    threadId: v.union(v.string(), v.null()),
    // "running" until the run ends, then completed | failed | cancelled | capped
    status: v.string(),
    summary: v.union(v.string(), v.null()),
    errorCode: v.optional(v.string()),
    requestedAt: v.string(), // ISO 8601 UTC
    finishedAt: v.optional(v.string()), // ISO 8601 UTC
  })
    .index("by_run", ["runId"])
    .index("by_lead", ["leadId"]),

  // Satisfaction survey feedback submitted by family members via the portal
  family_feedback: defineTable({
    leadId: v.id("leads"),
    familyAccessId: v.id("family_access"),
    submitterName: v.string(), // denormalized
    rating: v.number(),        // 1-5 stars
    comment: v.optional(v.string()),
    // Staff can mark feedback as reviewed/addressed
    reviewedAt: v.optional(v.string()),
    reviewedBy: v.optional(v.id("users")),
  })
    .index("by_lead", ["leadId"])
    .index("by_reviewed", ["reviewedAt"]),

  // ─── Family Messaging ────────────────────────────────────────────────────────
  // A message thread is per resident (leadId). Staff & family can post.
  family_messages: defineTable({
    leadId: v.id("leads"),
    // Who sent it
    senderType: v.union(v.literal("staff"), v.literal("family")),
    senderName: v.string(),             // denormalized for display
    senderId: v.optional(v.id("users")), // set when senderType = "staff"
    senderFamilyId: v.optional(v.id("family_access")), // set when senderType = "family"
    // Content
    body: v.string(),
    // Soft delete
    deletedAt: v.optional(v.string()),
  })
    .index("by_lead", ["leadId"]),

  // Tracks last-read cursor per participant so we can show unread counts
  family_message_reads: defineTable({
    leadId: v.id("leads"),
    readerType: v.union(v.literal("staff"), v.literal("family")),
    readerId: v.string(), // userId or familyAccessId
    lastReadAt: v.string(), // ISO timestamp
  })
    .index("by_lead_and_reader", ["leadId", "readerId"]),

  // Running summary of each resident's family conversation (times are ms since epoch, 0 = none)
  family_threads: defineTable({
    leadId: v.id("leads"),
    lastMessageAt: v.number(),
    lastBody: v.string(),
    lastFamilyMessageAt: v.number(),
    // Oldest family message no staff member has read yet
    firstUnreadFamilyAt: v.number(),
  })
    .index("by_lead", ["leadId"])
    .index("by_last", ["lastMessageAt"])
    .index("by_last_family", ["lastFamilyMessageAt"])
    .index("by_first_unread", ["firstUnreadFamilyAt"]),

  // ── RaiseTracker ──────────────────────────────────────────────────────────
  raise_employees: defineTable({
    userId: v.optional(v.id("users")),    // linked CRM user (optional)
    name: v.string(),
    role: v.string(),
    pin: v.string(),                      // hashed in practice; plain 4-digit for now
    hireDate: v.optional(v.string()),     // ISO date
    notes: v.optional(v.string()),        // manager notes
    createdBy: v.id("users"),
  }).index("by_name", ["name"]),

  raise_progress: defineTable({
    employeeId: v.id("raise_employees"),
    requirementId: v.string(),            // e.g. "food_handler"
    status: v.union(
      v.literal("complete"),
      v.literal("pending"),
      v.literal("incomplete"),
      v.literal("na"),
    ),
    expiryDate: v.optional(v.string()),   // ISO date
    updatedBy: v.id("users"),
  })
    .index("by_employee", ["employeeId"])
    .index("by_employee_and_req", ["employeeId", "requirementId"]),

  raise_completed_tasks: defineTable({
    employeeId: v.id("raise_employees"),
    taskId: v.string(),
    markedBy: v.id("users"),
  })
    .index("by_employee", ["employeeId"])
    .index("by_employee_and_task", ["employeeId", "taskId"]),

  raise_tasks: defineTable({
    title: v.string(),
    points: v.number(),
    category: v.string(),
    active: v.boolean(),
    createdBy: v.id("users"),
  }),

  raise_prizes: defineTable({
    title: v.string(),
    icon: v.string(),
    description: v.string(),
    active: v.boolean(),
    createdBy: v.id("users"),
  }),

  raise_history: defineTable({
    employeeId: v.id("raise_employees"),
    month: v.string(),                    // "YYYY-MM"
    points: v.number(),
    winner: v.boolean(),
    recordedBy: v.id("users"),
  })
    .index("by_employee", ["employeeId"])
    .index("by_month", ["month"]),

  // ── Chart imports ────────────────────────────────────────────────────────────
  // A received document read by AI; staff review what it found before anything enters the chart
  chart_imports: defineTable({
    leadId: v.id("leads"),
    locationId: v.optional(v.id("locations")),
    storageId: v.id("_storage"),
    fileName: v.string(),
    mimeType: v.string(),
    status: v.union(
      v.literal("reading"),
      v.literal("ready"),
      v.literal("failed"),
      v.literal("applied"),
      v.literal("dismissed"),
    ),
    error: v.optional(v.string()),
    extracted: v.optional(extractionValidator),
    uploadedBy: v.id("users"),
    uploadedByName: v.string(),
    uploadedAt: v.string(),
    startedAt: v.string(),
    appliedBy: v.optional(v.id("users")),
    appliedByName: v.optional(v.string()),
    appliedAt: v.optional(v.string()),
    appliedFields: v.optional(v.array(v.string())),
    // What else was charted from this document
    chartedMeds: v.optional(v.number()),
    chartedVitals: v.optional(v.number()),
    chartedNoteId: v.optional(v.id("clinical_notes")),
  })
    .index("by_lead", ["leadId"]),

  // ── AI Clinical Notes (milestone-31) ─────────────────────────────────────────
  clinical_notes: defineTable({
    leadId: v.id("leads"),
    // Set when the note came from a received document rather than generated from charting
    sourceImportId: v.optional(v.id("chart_imports")),
    sourceFileName: v.optional(v.string()),
    // The AI-generated narrative that staff can review and edit
    aiGeneratedNote: v.string(),
    // Editable final note (after staff review) — starts as a copy of aiGeneratedNote
    finalNote: v.string(),
    // AI-suggested care plan bullets
    carePlanSuggestions: v.optional(v.string()),
    // ISO date range of data used to generate the note
    dataRangeStart: v.string(),
    dataRangeEnd: v.string(),
    // What data was included
    includedAssessments: v.boolean(),
    includedIncidents: v.boolean(),
    includedActivities: v.boolean(),
    // Staff who saved/approved the note
    savedBy: v.optional(v.id("users")),
    savedAt: v.optional(v.string()),
    // Who triggered generation
    generatedBy: v.id("users"),
  })
    .index("by_lead", ["leadId"]),

  // ── Recurring Utah compliance checklist (milestone-106) ──────────────────────
  compliance_items: defineTable({
    locationId: v.id("locations"),
    title: v.string(),
    ruleRef: v.string(),
    category: v.string(),
    cadence: complianceCadenceValidator,
    detail: v.optional(v.string()),
    ownerRole: v.string(),
    // An existing log elsewhere in the app that already proves this item
    linkKey: v.optional(complianceLinkValidator),
    sortOrder: v.number(),
    isActive: v.boolean(),
  }).index("by_location", ["locationId"]),

  compliance_signoffs: defineTable({
    itemId: v.id("compliance_items"),
    locationId: v.id("locations"),
    periodKey: v.string(), // e.g. "D-2026-11-09", "W-2026-46", "Q-2026-4"
    periodLabel: v.string(),
    dueDate: v.string(),   // YYYY-MM-DD, end of the period
    status: v.union(v.literal("complete"), v.literal("exception")),
    notes: v.optional(v.string()),
    completedAt: v.string(), // ISO 8601 UTC
    completedById: v.id("users"),
    completedByName: v.string(),
  })
    .index("by_item_and_period", ["itemId", "periodKey"])
    .index("by_location_and_completed", ["locationId", "completedAt"]),

  // Infection control log: one row per resident or staff infection case
  infection_cases: defineTable({
    locationId: v.id("locations"),
    personType: infectionPersonTypeValidator,
    leadId: v.optional(v.id("leads")),      // set for resident cases
    personName: v.string(),                 // resident or staff member's name, kept for history
    unitNumber: v.optional(v.string()),
    infectionType: infectionTypeValidator,
    onsetDate: v.string(),                  // YYYY-MM-DD, community-local
    symptoms: v.string(),
    cultureResult: v.optional(v.string()),
    antibiotic: v.optional(v.string()),
    antibioticStart: v.optional(v.string()),  // YYYY-MM-DD
    antibioticEnd: v.optional(v.string()),    // YYYY-MM-DD
    isolation: v.boolean(),
    isolationType: v.optional(isolationTypeValidator),
    physicianNotified: v.boolean(),
    familyNotified: v.boolean(),
    hospitalized: v.optional(v.boolean()),
    notes: v.optional(v.string()),
    status: infectionStatusValidator,
    resolvedDate: v.optional(v.string()),   // YYYY-MM-DD
    reportedById: v.id("users"),
    reportedByName: v.string(),
  })
    .index("by_location_and_onset", ["locationId", "onsetDate"])
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_lead", ["leadId"]),

  // Hospital transfers and leaves of absence. A resident is "out" while a row has status "out".
  resident_leaves: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    residentName: v.string(),               // kept for history
    unitNumber: v.optional(v.string()),
    kind: leaveKindValidator,
    reason: v.string(),
    destination: v.optional(v.string()),    // hospital or where they went
    outAt: v.string(),                      // ISO 8601 UTC
    expectedReturn: v.optional(v.string()), // YYYY-MM-DD
    status: leaveStatusValidator,
    endedAt: v.optional(v.string()),        // ISO 8601 UTC, when they came back or the stay closed
    outcomeNote: v.optional(v.string()),
    // Return checklist
    reassessed: v.optional(v.boolean()),
    medsReconciled: v.optional(v.boolean()),
    familyNotifiedOnReturn: v.optional(v.boolean()),
    returnNotes: v.optional(v.string()),
    loggedById: v.id("users"),
    loggedByName: v.string(),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_out", ["locationId", "outAt"])
    .index("by_lead_and_status", ["leadId", "status"])
    .index("by_lead_and_out", ["leadId", "outAt"]),

  // Preventive maintenance schedule settings, one per community: interval overrides, the
  // community's own tasks, and each task's latest completion (denormalized from pm_logs).
  pm_settings: defineTable({
    locationId: v.id("locations"),
    intervals: v.record(v.string(), v.number()),
    customTasks: v.array(v.object({ key: v.string(), name: v.string(), group: v.string(), days: v.number() })),
    last: v.record(v.string(), v.object({ on: v.string(), by: v.string() })),
  }).index("by_location", ["locationId"]),

  // Each time a preventive maintenance task was done
  pm_logs: defineTable({
    locationId: v.id("locations"),
    taskKey: v.string(),
    taskName: v.string(),        // kept for history if the task is removed
    doneOn: v.string(),          // YYYY-MM-DD, the community's calendar day
    note: v.optional(v.string()),
    doneById: v.id("users"),
    doneByName: v.string(),
  })
    .index("by_location_and_task_and_date", ["locationId", "taskKey", "doneOn"])
    .index("by_location_and_date", ["locationId", "doneOn"]),

  // Licensed contractors or certified employees who run the pest control program (R432-270-25(3))
  pest_providers: defineTable({
    locationId: v.id("locations"),
    kind: v.union(v.literal("contractor"), v.literal("employee")),
    name: v.string(),
    company: v.optional(v.string()),
    licenseNumber: v.string(),
    licenseExpires: v.string(),  // YYYY-MM-DD
    phone: v.optional(v.string()),
    active: v.boolean(),
  }).index("by_location_and_active", ["locationId", "active"]),

  // Each pest control service visit or inspection
  pest_visits: defineTable({
    locationId: v.id("locations"),
    serviceDate: v.string(),     // YYYY-MM-DD
    providerId: v.optional(v.id("pest_providers")),
    providerName: v.string(),    // kept if the provider is removed
    areas: v.array(v.string()),
    pests: v.array(v.string()),
    activity: v.union(v.literal("none"), v.literal("low"), v.literal("moderate"), v.literal("high")),
    findings: v.optional(v.string()),
    treatment: v.optional(v.string()),
    followUp: v.optional(v.string()),
    loggedById: v.id("users"),
    loggedByName: v.string(),
  }).index("by_location_and_date", ["locationId", "serviceDate"]),

  // Vehicles used to drive residents
  vehicles: defineTable({
    locationId: v.id("locations"),
    name: v.string(),            // "Bus 1, 2019 Ford Transit"
    plate: v.optional(v.string()),
    seats: v.optional(v.number()),
    wheelchair: v.boolean(),
    active: v.boolean(),         // false = retired, logs kept
  }).index("by_location_and_active", ["locationId", "active"]),

  // Weekly inspections and service entries for a vehicle
  vehicle_logs: defineTable({
    locationId: v.id("locations"),
    vehicleId: v.id("vehicles"),
    kind: v.union(v.literal("inspection"), v.literal("oil"), v.literal("tires_brakes"), v.literal("repair"), v.literal("other")),
    date: v.string(),            // YYYY-MM-DD
    mileage: v.optional(v.number()),
    passed: v.optional(v.boolean()),        // inspections only
    nextDueDate: v.optional(v.string()),    // service only, YYYY-MM-DD
    nextDueMiles: v.optional(v.number()),   // service only
    notes: v.optional(v.string()),
    loggedById: v.id("users"),
    loggedByName: v.string(),
  })
    .index("by_vehicle_and_date", ["vehicleId", "date"])
    .index("by_vehicle_and_kind_and_date", ["vehicleId", "kind", "date"])
    .index("by_location_and_date", ["locationId", "date"]),

  // Training for staff who drive residents; counts once the Executive Director approves it
  driver_trainings: defineTable({
    locationId: v.id("locations"),
    staffId: v.id("users"),
    staffName: v.string(),
    date: v.string(),            // YYYY-MM-DD
    topic: v.string(),
    expires: v.optional(v.string()),        // YYYY-MM-DD renewal date
    notes: v.optional(v.string()),
    approvedById: v.optional(v.id("users")),
    approvedByName: v.optional(v.string()),
    approvedAt: v.optional(v.string()),     // ISO 8601 UTC
    loggedById: v.id("users"),
    loggedByName: v.string(),
  }).index("by_location_and_date", ["locationId", "date"]),

  // Monthly maintenance budget per spending category, one row per community (cents by category key)
  maint_budgets: defineTable({
    locationId: v.id("locations"),
    monthly: v.record(v.string(), v.number()),
    updatedByName: v.string(),
    updatedAt: v.string(),       // ISO 8601 UTC
  }).index("by_location", ["locationId"]),

  // Maintenance spenddown log
  maint_expenses: defineTable({
    locationId: v.id("locations"),
    date: v.string(),            // YYYY-MM-DD
    category: v.string(),        // BUDGET_CATEGORIES key
    vendorName: v.string(),      // picked from the vendor directory or typed in; blank if none
    description: v.string(),
    amountCents: v.number(),
    loggedById: v.id("users"),
    loggedByName: v.string(),
  }).index("by_location_and_date", ["locationId", "date"]),

  // ─── Bulk scan inbox ──────────────────────────────────────────────────────────
  // A scanned or uploaded document waiting to be identified, reviewed and filed
  scan_inbox: defineTable({
    locationId: v.id("locations"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    mimeType: v.string(),
    status: v.union(v.literal("reading"), v.literal("ready"), v.literal("failed"), v.literal("filed"), v.literal("dismissed")),
    error: v.optional(v.string()),
    suggestion: v.optional(suggestionValidator),
    // Best match for the name the reader found, picked when reading finishes
    matchedUserId: v.optional(v.id("users")),
    matchedLeadId: v.optional(v.id("leads")),
    // Unset for scans and faxes that arrived by email
    uploadedBy: v.optional(v.id("users")),
    uploadedByName: v.string(),
    uploadedAt: v.string(),
    startedAt: v.string(),
    // How it arrived; unset means a staff member scanned or uploaded it in the app
    source: v.optional(v.union(v.literal("app"), v.literal("scan"), v.literal("fax"))),
    sender: v.optional(v.string()),        // who sent the email (printer, fax service, outside office)
    subject: v.optional(v.string()),
    filedByName: v.optional(v.string()),
    filedAt: v.optional(v.string()),
    filedTarget: v.optional(v.string()),   // FILING_TARGETS key
    filedPersonName: v.optional(v.string()),
    filedUserId: v.optional(v.id("users")),
    filedLeadId: v.optional(v.id("leads")),
    // Training sign-in sheets: what the reader found, and the record it became
    training: v.optional(trainingReadValidator),
    filedSessionId: v.optional(v.id("training_sessions")),
    // Resident vaccine cards and TB results: each dose the reader found
    vaccines: v.optional(v.array(vaccineReadValidator)),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_uploaded_at", ["locationId", "uploadedAt"]),

  // ─── Printer & fax intake (scan-to-email through Postmark) ──────────────────
  // Single row: the shared Postmark inbound address and the secret key on the webhook link
  scan_intake_settings: defineTable({
    webhookKey: v.string(),
    inboundAddress: v.optional(v.string()),   // e.g. abc123@inbound.postmarkapp.com
    lastReceivedAt: v.optional(v.string()),
    updatedByName: v.optional(v.string()),
  }),

  // Each community's code, added to the inbound address so mail lands in the right inbox
  scan_intake_mailboxes: defineTable({
    locationId: v.id("locations"),
    token: v.string(),
  })
    .index("by_token", ["token"])
    .index("by_location", ["locationId"]),

  // One row per email received, so retries from Postmark are applied once
  // and emails with nothing usable are still on record
  scan_intake_messages: defineTable({
    messageId: v.string(),
    locationId: v.optional(v.id("locations")),
    sender: v.string(),
    subject: v.string(),
    receivedAt: v.string(),
    documentCount: v.number(),
    problem: v.optional(v.string()),
  })
    .index("by_message_id", ["messageId"])
    .index("by_location_and_received_at", ["locationId", "receivedAt"]),

  // Personnel-file papers that don't expire (I-9, W-4, application, handbook acknowledgment)
  staff_documents: defineTable({
    userId: v.id("users"),
    kind: v.string(),          // STAFF_FILE_KINDS key
    storageId: v.id("_storage"),
    fileName: v.string(),
    documentDate: v.optional(v.string()),  // YYYY-MM-DD
    notes: v.optional(v.string()),
    addedByName: v.string(),
    addedAt: v.string(),
  }).index("by_user", ["userId"]),

  // ─── Missing document alerts ────────────────────────────────────────────────
  // A document staff are waiting to receive (physician order, TB result) from someone outside
  awaited_documents: defineTable({
    locationId: v.id("locations"),
    personKind: v.union(v.literal("staff"), v.literal("resident")),
    userId: v.optional(v.id("users")),
    leadId: v.optional(v.id("leads")),
    personName: v.string(),
    target: v.string(),                    // FILING_TARGETS key
    label: v.string(),
    fromWhom: v.optional(v.string()),      // e.g. "Dr. Patel's office"
    dueDate: v.optional(v.string()),       // YYYY-MM-DD, calendar day
    notes: v.optional(v.string()),
    // waiting → arrived (a scan matched it) → received (filed); cancelled when no longer needed
    status: v.union(v.literal("waiting"), v.literal("arrived"), v.literal("received"), v.literal("cancelled")),
    scanId: v.optional(v.id("scan_inbox")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.string(),
    requestedAt: v.string(),
    arrivedAt: v.optional(v.string()),
    closedAt: v.optional(v.string()),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_user_and_status", ["userId", "status"])
    .index("by_lead_and_status", ["leadId", "status"]),

  // A scan or fax that matched an awaited or missing document, until it's filed or dismissed
  scan_alerts: defineTable({
    locationId: v.id("locations"),
    scanId: v.id("scan_inbox"),
    kind: v.union(v.literal("awaited"), v.literal("missing")),
    awaitedId: v.optional(v.id("awaited_documents")),
    personKind: v.union(v.literal("staff"), v.literal("resident")),
    personName: v.string(),
    label: v.string(),
    detail: v.optional(v.string()),
    status: v.union(v.literal("open"), v.literal("closed")),
    createdAt: v.string(),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_scan", ["scanId"]),

  // ─── Resident immunizations & TB screening ──────────────────────────────────
  // One row per dose or test; a declined dose is kept as a record of the refusal
  resident_vaccines: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    vaccine: vaccineKindValidator,
    date: v.string(),                         // YYYY-MM-DD given, read, or declined
    result: v.optional(tbResultValidator),    // TB tests only
    product: v.optional(v.string()),          // e.g. "Fluzone High-Dose", "Prevnar 20"
    declined: v.optional(v.boolean()),
    notes: v.optional(v.string()),
    scanId: v.optional(v.id("scan_inbox")),   // the scanned card it came from
    addedBy: v.id("users"),
    addedByName: v.string(),
    addedAt: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  // ─── Visitor sign-in log (front desk and lobby tablet) ───────────────────────
  visitor_logs: defineTable({
    locationId: v.id("locations"),
    visitorName: v.string(),
    phone: v.optional(v.string()),
    reason: v.union(
      v.literal("family"), v.literal("friend"), v.literal("healthcare"), v.literal("vendor"),
      v.literal("tour"), v.literal("volunteer"), v.literal("other"),
    ),
    leadId: v.optional(v.id("leads")),   // resident being visited
    visitingName: v.string(),            // resident name snapshot, or who else they're seeing
    notes: v.optional(v.string()),
    status: v.union(v.literal("in"), v.literal("out")),
    signedInAt: v.string(),              // ISO UTC
    signedOutAt: v.optional(v.string()),
    selfService: v.boolean(),            // signed in on the lobby tablet
    signedInById: v.id("users"),
    signedInByName: v.string(),
    signedOutByName: v.optional(v.string()),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_signedInAt", ["locationId", "signedInAt"])
    .index("by_lead_and_signedInAt", ["leadId", "signedInAt"])
    .searchIndex("search_visitor", { searchField: "visitorName", filterFields: ["locationId"] }),

  // ─── Call light log: when a resident called and how long until staff answered ─
  call_lights: defineTable({
    locationId: v.id("locations"),
    leadId: v.optional(v.id("leads")),
    residentName: v.string(),            // snapshot, or "Apt 12" when no resident was picked
    room: v.optional(v.string()),
    source: callSourceValidator,
    status: v.union(v.literal("open"), v.literal("answered")),
    calledAt: v.string(),                // ISO UTC
    answeredAt: v.optional(v.string()),
    responseSeconds: v.optional(v.number()),
    reason: v.optional(callReasonValidator),
    notes: v.optional(v.string()),
    enteredLater: v.boolean(),           // typed in from the call system printout, not timed live
    loggedById: v.id("users"),
    loggedByName: v.string(),
    answeredById: v.optional(v.id("users")),
    answeredByName: v.optional(v.string()),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_calledAt", ["locationId", "calledAt"])
    .index("by_lead_and_calledAt", ["leadId", "calledAt"]),

  // Itemized personal belongings per resident: logged at move-in, reviewed at move-out.
  resident_belongings: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    item: v.string(),
    description: v.optional(v.string()),
    category: v.union(
      v.literal("clothing"), v.literal("jewelry"), v.literal("electronics"), v.literal("furniture"),
      v.literal("mobility"), v.literal("medical"), v.literal("documents"), v.literal("keepsakes"), v.literal("other"),
    ),
    quantity: v.number(),
    valueCents: v.optional(v.number()),
    photoStorageId: v.optional(v.id("_storage")),
    addedOn: v.string(),                 // YYYY-MM-DD, local calendar day
    status: v.union(
      v.literal("in_room"), v.literal("returned"), v.literal("donated"), v.literal("discarded"), v.literal("missing"),
    ),
    statusNote: v.optional(v.string()),
    reviewedAt: v.optional(v.string()),  // ISO UTC, when a move-out outcome was set
    reviewedByName: v.optional(v.string()),
    addedById: v.id("users"),
    addedByName: v.string(),
    updatedByName: v.optional(v.string()),
  }).index("by_lead", ["leadId"]),

  // Resident or family sign-off on the belongings list at a point in time.
  belongings_acks: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    kind: v.union(v.literal("move_in"), v.literal("update"), v.literal("move_out")),
    signerName: v.string(),
    relationship: v.string(),            // "Self", "Daughter", "POA"...
    signatureStorageId: v.optional(v.id("_storage")),
    signedAt: v.string(),                // ISO UTC
    witnessedById: v.id("users"),
    witnessedByName: v.string(),
    itemCount: v.number(),
    valueCents: v.number(),
    fingerprint: v.string(),             // list contents at signing, to detect later changes
  }).index("by_lead_and_signedAt", ["leadId", "signedAt"]),

  // Packages and mail received at the front desk for residents, until handed off.
  package_logs: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    residentName: v.string(),            // snapshot at receipt
    unitNumber: v.optional(v.string()),
    kind: v.union(v.literal("package"), v.literal("mail"), v.literal("perishable"), v.literal("other")),
    carrier: v.union(
      v.literal("usps"), v.literal("ups"), v.literal("fedex"), v.literal("amazon"),
      v.literal("dhl"), v.literal("courier"), v.literal("other"),
    ),
    description: v.optional(v.string()),
    trackingNumber: v.optional(v.string()),
    pieces: v.number(),
    storedAt: v.optional(v.string()),    // shelf / bin where it's kept
    status: v.union(v.literal("waiting"), v.literal("delivered"), v.literal("returned")),
    receivedAt: v.string(),              // ISO UTC
    receivedById: v.id("users"),
    receivedByName: v.string(),
    handedTo: v.optional(v.string()),    // who took it: the resident, or a family member
    closedAt: v.optional(v.string()),    // ISO UTC, delivered or returned
    closedByName: v.optional(v.string()),// staff who handed it off / sent it back
    closeNote: v.optional(v.string()),
    familyUpdateId: v.optional(v.id("family_updates")),
  })
    .index("by_location_and_status_and_receivedAt", ["locationId", "status", "receivedAt"])
    .index("by_location_and_receivedAt", ["locationId", "receivedAt"])
    .index("by_lead_and_receivedAt", ["leadId", "receivedAt"]),

  // ─── Resident council ────────────────────────────────────────────────────────
  council_meetings: defineTable({
    locationId: v.id("locations"),
    meetingDate: v.string(),             // YYYY-MM-DD, community's calendar day
    startTime: v.optional(v.string()),   // HH:mm
    place: v.optional(v.string()),       // room where it's held
    agenda: v.optional(v.string()),      // new business planned ahead
    status: v.union(v.literal("scheduled"), v.literal("held"), v.literal("cancelled")),
    attendeeLeadIds: v.array(v.id("leads")), // bounded by community size
    otherAttendees: v.optional(v.string()),  // staff, family, guests
    minutes: v.optional(v.string()),
    // Concerns carried in as old business when the minutes were recorded
    oldBusinessIds: v.optional(v.array(v.id("council_concerns"))),
    recordedAt: v.optional(v.string()),
    recordedByName: v.optional(v.string()),
    createdById: v.id("users"),
    createdByName: v.string(),
  }).index("by_location_and_date", ["locationId", "meetingDate"]),

  council_concerns: defineTable({
    locationId: v.id("locations"),
    meetingId: v.id("council_meetings"),
    meetingDate: v.string(),             // copy of the meeting day, for carry-forward
    concern: v.string(),
    raisedByName: v.optional(v.string()),
    category: v.union(
      v.literal("care"), v.literal("staff"), v.literal("dining"), v.literal("housekeeping"),
      v.literal("billing"), v.literal("rights"), v.literal("safety"), v.literal("activities"), v.literal("other"),
    ),
    status: v.union(v.literal("open"), v.literal("in_progress"), v.literal("resolved")),
    ownerId: v.optional(v.id("users")),
    ownerName: v.optional(v.string()),
    dueDate: v.optional(v.string()),     // YYYY-MM-DD
    response: v.optional(v.string()),
    respondedAt: v.optional(v.string()),
    respondedByName: v.optional(v.string()),
    grievanceId: v.optional(v.id("grievances")),
    taskId: v.optional(v.id("tasks")),
    createdById: v.id("users"),
    createdByName: v.string(),
  })
    .index("by_meeting", ["meetingId"])
    .index("by_location_and_status_and_meetingDate", ["locationId", "status", "meetingDate"]),

  // One life story per resident: preferences, routines and history staff should know
  resident_life_stories: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    preferredName: v.optional(v.string()),
    sections: lifeStorySectionsValidator,
    updatedAt: v.string(),
    updatedByName: v.string(),
  }).index("by_lead", ["leadId"]),

  // Family contributions wait here until staff approve them into the story
  life_story_suggestions: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    section: lifeStorySectionKeyValidator,
    text: v.string(),
    familyAccessId: v.id("family_access"),
    submitterName: v.string(),
    relationship: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("declined")),
    reviewNote: v.optional(v.string()),
    reviewedAt: v.optional(v.string()),
    reviewedByName: v.optional(v.string()),
  })
    .index("by_lead_and_status", ["leadId", "status"])
    .index("by_family_and_status", ["familyAccessId", "status"]),

  // Signed POLST, DNR orders, living wills and healthcare POA papers on file for a resident
  advance_directive_forms: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    kind: formKindValidator,
    signedOn: v.string(),               // YYYY-MM-DD
    expiresOn: v.optional(v.string()),  // YYYY-MM-DD
    physicianName: v.optional(v.string()),
    notes: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    fileName: v.optional(v.string()),
    active: v.boolean(),                // false once replaced or revoked
    addedAt: v.string(),
    addedByName: v.string(),
    retiredAt: v.optional(v.string()),
    retiredByName: v.optional(v.string()),
  })
    .index("by_lead", ["leadId"])
    .index("by_location_and_active", ["locationId", "active"]),

  // Every time staff confirm or change a resident's code status
  code_status_reviews: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    status: codeStatusValidator,
    previousStatus: v.optional(storedDirectiveValidator),
    reviewedOn: v.string(),             // YYYY-MM-DD
    nextReviewOn: v.string(),           // YYYY-MM-DD
    confirmedWith: v.optional(v.string()),
    notes: v.optional(v.string()),
    reviewedByName: v.string(),
  }).index("by_lead", ["leadId"]),

  // Lab tests ordered for a resident and, once back, their results
  lab_orders: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    testName: v.string(),
    labName: v.optional(v.string()),
    orderedBy: v.optional(v.string()),     // ordering provider
    orderedOn: v.string(),                 // YYYY-MM-DD
    dueOn: v.string(),                     // YYYY-MM-DD: when the draw or result is expected
    notes: v.optional(v.string()),
    physicianOrderId: v.optional(v.id("physician_orders")),
    status: labStatusValidator,
    // Work list the lab sits on: waiting for a result, abnormal result waiting for a nurse, or done
    queue: v.union(v.literal("pending"), v.literal("review"), v.literal("done")),
    resultedOn: v.optional(v.string()),    // YYYY-MM-DD
    components: v.optional(v.array(labComponentValidator)), // capped at LIMITS.components
    summary: v.optional(v.string()),
    abnormal: v.optional(v.boolean()),
    critical: v.optional(v.boolean()),
    reportStorageId: v.optional(v.id("_storage")),
    reportFileName: v.optional(v.string()),
    enteredByName: v.string(),
    enteredAt: v.string(),
    resultedByName: v.optional(v.string()),
    reviewedAt: v.optional(v.string()),
    reviewedByName: v.optional(v.string()),
    reviewNote: v.optional(v.string()),
    providerNotified: v.optional(v.boolean()),
    cancelReason: v.optional(v.string()),
    cancelledByName: v.optional(v.string()),
  })
    .index("by_lead_and_ordered", ["leadId", "orderedOn"])
    .index("by_location_and_queue_and_due", ["locationId", "queue", "dueOn"]),

  // Volunteers per community: website sign-ups and staff-added profiles
  volunteers: defineTable({
    locationId: v.id("locations"),
    name: v.string(),
    email: v.optional(v.string()),       // lowercased
    phone: v.optional(v.string()),
    interests: v.array(v.string()),      // bounded by INTERESTS
    availability: v.optional(v.string()),
    notes: v.optional(v.string()),
    emergencyContact: v.optional(v.string()),
    status: v.union(v.literal("applied"), v.literal("active"), v.literal("inactive")),
    source: v.union(v.literal("website"), v.literal("staff")),
    checkStatus: v.union(v.literal("not_started"), v.literal("pending"), v.literal("cleared"), v.literal("failed")),
    checkClearedOn: v.optional(v.string()),   // YYYY-MM-DD
    checkExpiresOn: v.optional(v.string()),   // YYYY-MM-DD
    checkNote: v.optional(v.string()),
    checkUpdatedByName: v.optional(v.string()),
    // Kept in step with volunteer_hours so the list never sums the log
    totalMinutes: v.number(),
    lastVisitOn: v.optional(v.string()),      // YYYY-MM-DD
    createdAt: v.string(),                    // ISO
    createdByName: v.optional(v.string()),
  })
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_email", ["locationId", "email"])
    .index("by_location_and_createdAt", ["locationId", "createdAt"]),

  // Each resident's evacuation needs, shown on the emergency evacuation roster
  evacuation_profiles: defineTable({
    leadId: v.id("leads"),
    locationId: v.id("locations"),
    assistance: assistanceValidator,
    needs: v.array(v.string()),
    notes: v.optional(v.string()),
    updatedAt: v.string(),
    updatedByName: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  volunteer_hours: defineTable({
    locationId: v.id("locations"),
    volunteerId: v.id("volunteers"),
    day: v.string(),                          // YYYY-MM-DD, local calendar day
    minutes: v.number(),
    activity: v.optional(v.string()),
    loggedAt: v.string(),                     // ISO
    loggedByName: v.string(),
  })
    .index("by_volunteer_and_day", ["volunteerId", "day"])
    .index("by_location_and_day", ["locationId", "day"]),

  // Staff-to-staff recognition, shown on the monthly highlights board
  shoutouts: defineTable({
    locationId: v.id("locations"),
    fromUserId: v.id("users"),
    fromName: v.string(),
    toUserId: v.id("users"),
    toName: v.string(),
    value: shoutoutValueValidator,
    message: v.string(),
    createdAt: v.string(),                    // ISO
  })
    .index("by_location_and_createdAt", ["locationId", "createdAt"])
    .index("by_to_user_and_createdAt", ["toUserId", "createdAt"])
    .index("by_from_user_and_createdAt", ["fromUserId", "createdAt"]),

  // Sections switched on or off. No locationId = the company-wide default.
  feature_settings: defineTable({
    locationId: v.optional(v.id("locations")),
    feature: featureValidator,
    enabled: v.boolean(),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  }).index("by_location_and_feature", ["locationId", "feature"]),

  // Role permission changes. No row = the built-in default. No locationId = company-wide.
  role_permissions: defineTable({
    locationId: v.optional(v.id("locations")),
    role: permissionRoleValidator,
    area: permissionAreaValidator,
    level: permissionLevelValidator,
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  }).index("by_location_and_role_and_area", ["locationId", "role", "area"]),

  // One person's access in one area, replacing their role's level until expiresAt (if set)
  staff_permissions: defineTable({
    userId: v.id("users"),
    locationId: v.optional(v.id("locations")), // the person's community when granted (for listing)
    area: permissionAreaValidator,
    level: permissionLevelValidator,
    expiresAt: v.optional(v.string()),        // ISO; no value = until removed
    reason: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  })
    .index("by_user_and_area", ["userId", "area"])
    .index("by_location", ["locationId"]),

  // Idle sign-out rule. No locationId = the company-wide default (see autoLockLogic)
  auto_lock_settings: defineTable({
    locationId: v.optional(v.id("locations")),
    idleMinutes: v.number(),                  // 0 = never
    appliesTo: autoLockAppliesToValidator,
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  }).index("by_location", ["locationId"]),

  // Outside software each community uses (billing, pharmacy...), one row per community and system
  integrations: defineTable({
    locationId: v.id("locations"),
    system: integrationSystemValidator,
    vendorName: v.optional(v.string()),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    apiAccess: integrationApiAccessValidator,
    baaSigned: v.boolean(),
    notes: v.optional(v.string()),
    enabled: v.boolean(),
    lastSyncAt: v.optional(v.string()),      // ISO; set by the connections once built
    lastError: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  }).index("by_location_and_system", ["locationId", "system"]),

  // Sync log: setup changes now, sync runs and errors once connections exist
  integration_events: defineTable({
    locationId: v.id("locations"),
    system: integrationSystemValidator,
    kind: integrationEventKindValidator,
    message: v.string(),
    at: v.string(),                           // ISO
    byName: v.optional(v.string()),
  }).index("by_location_and_at", ["locationId", "at"]),

  // How a community's charges map to accounts in its accounting software (only changed names are stored)
  billing_export_settings: defineTable({
    locationId: v.id("locations"),
    accounts: v.record(v.string(), v.string()),
    format: billingExportFormatValidator,
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  }).index("by_location", ["locationId"]),

  // A resident's customer ID in the accounting software, so exports land on the right account
  billing_customer_links: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    externalId: v.string(),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  // A resident's patient ID in the pharmacy's system, so order sheets and med lists match up
  pharmacy_patient_links: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    externalId: v.string(),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  // Staff assistant questions per person per UTC hour, for the rate limit (chats themselves aren't stored)
  assistant_usage: defineTable({
    userId: v.id("users"),
    hour: v.string(), // "YYYY-MM-DDTHH" UTC
    count: v.number(),
  }).index("by_user_and_hour", ["userId", "hour"]),

  // A resident's patient ID in an outside provider's record system (doctor office, home health, hospice)
  provider_patient_links: defineTable({
    locationId: v.id("locations"),
    leadId: v.id("leads"),
    externalId: v.string(),
    updatedAt: v.string(),                    // ISO
    updatedByName: v.string(),
  })
    .index("by_lead", ["leadId"])
    .index("by_location", ["locationId"]),

  // Monday/Friday building walkthroughs by the maintenance director and executive director.
  // results is bounded by the fixed checklist (walkthroughLogic WALK_ITEMS).
  walkthroughs: defineTable({
    locationId: v.id("locations"),
    walker: walkerValidator,
    walkDate: v.string(),                     // YYYY-MM-DD, community local day
    walkedById: v.id("users"),
    walkedByName: v.string(),
    completedAt: v.string(),                  // ISO
    results: v.array(v.object({
      key: v.string(),
      status: walkResultStatusValidator,
      note: v.optional(v.string()),
      photoStorageId: v.optional(v.id("_storage")),
      workOrderId: v.optional(v.id("work_orders")),
    })),
    issueCount: v.number(),
    notes: v.optional(v.string()),
  }).index("by_location_and_date", ["locationId", "walkDate"]),

  // Tagged equipment. tagNumber is the community's running number shown as AST-0001.
  assets: defineTable({
    locationId: v.id("locations"),
    tagNumber: v.number(),
    name: v.string(),
    nameLower: v.string(),                    // for sorting
    category: assetCategoryValidator,
    status: assetStatusValidator,
    area: v.optional(v.string()),             // "Kitchen", "Room 114"
    manufacturer: v.optional(v.string()),
    model: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
    purchaseDate: v.optional(v.string()),     // YYYY-MM-DD
    warrantyEnds: v.optional(v.string()),     // YYYY-MM-DD
    costCents: v.optional(v.number()),
    vendorId: v.optional(v.id("vendors")),
    notes: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
    createdBy: v.id("users"),
    updatedAt: v.string(),                    // ISO
  })
    .index("by_location_and_tag", ["locationId", "tagNumber"])
    .index("by_location_and_category", ["locationId", "category"])
    .index("by_location_and_status", ["locationId", "status"]),

  // History on an asset: repairs, inspections, service visits, status changes
  asset_events: defineTable({
    assetId: v.id("assets"),
    locationId: v.id("locations"),
    kind: assetEventKindValidator,
    date: v.string(),                         // YYYY-MM-DD
    summary: v.string(),
    costCents: v.optional(v.number()),
    workOrderId: v.optional(v.id("work_orders")),
    byId: v.id("users"),
    byName: v.string(),
    createdAt: v.string(),                    // ISO
  }).index("by_asset_and_date", ["assetId", "date"]),

  // Kitchen inspections and service visits (health department, hood, Ansul, dietitian, grease trap).
  // findings is capped at MAX_FINDINGS (kitchenInspectionLogic).
  kitchen_inspections: defineTable({
    locationId: v.id("locations"),
    type: kitchenTypeValidator,
    date: v.string(),                         // YYYY-MM-DD
    nextDue: v.string(),                      // YYYY-MM-DD
    result: kitchenResultValidator,
    inspector: v.optional(v.string()),        // inspector, vendor or dietitian name
    score: v.optional(v.number()),
    notes: v.optional(v.string()),
    certificateStorageId: v.optional(v.id("_storage")),
    certificateName: v.optional(v.string()),
    findings: v.array(v.object({
      text: v.string(),
      critical: v.boolean(),
      correctedOn: v.optional(v.string()),    // YYYY-MM-DD
      correctedNote: v.optional(v.string()),
      correctedByName: v.optional(v.string()),
    })),
    openFindings: v.number(),
    recordedById: v.id("users"),
    recordedByName: v.string(),
    recordedAt: v.string(),                   // ISO
  })
    .index("by_location_and_type_and_date", ["locationId", "type", "date"])
    .index("by_location_and_date", ["locationId", "date"])
    .index("by_location_and_open", ["locationId", "openFindings"]),

  // Witnessed destruction of discontinued, expired or wasted medications (two signatures)
  med_destructions: defineTable({
    locationId: v.id("locations"),
    leadId: v.optional(v.id("leads")),
    residentName: v.optional(v.string()),
    medicationId: v.optional(v.id("medications")),
    medName: v.string(),
    quantity: v.string(),                     // "14 tablets", "1 inhaler"
    rxNumber: v.optional(v.string()),
    isControlled: v.boolean(),
    reason: medDestructionReasonValidator,
    method: medDestructionMethodValidator,
    destroyedOn: v.string(),                  // YYYY-MM-DD
    destroyedById: v.id("users"),
    destroyedByName: v.string(),
    witnessName: v.string(),
    witnessTitle: v.optional(v.string()),     // "RN", "Pharmacist"
    // Second witness signature (required for new entries; older entries have one)
    secondWitnessName: v.optional(v.string()),
    secondWitnessTitle: v.optional(v.string()),
    notes: v.optional(v.string()),
    recordedAt: v.string(),                   // ISO
  }).index("by_location_and_date", ["locationId", "destroyedOn"]),

  // Sharps and regulated medical waste picked up by a licensed hauler
  medical_waste_pickups: defineTable({
    locationId: v.id("locations"),
    kind: wasteKindValidator,
    pickupDate: v.string(),                   // YYYY-MM-DD
    hauler: v.string(),
    manifestNumber: v.optional(v.string()),
    containers: v.number(),
    weightLbs: v.optional(v.number()),
    manifestStorageId: v.optional(v.id("_storage")),
    notes: v.optional(v.string()),
    recordedById: v.id("users"),
    recordedByName: v.string(),
    recordedAt: v.string(),
  }).index("by_location_and_date", ["locationId", "pickupDate"]),

  // Monthly two-person review of the destruction log and waste storage
  med_waste_audits: defineTable({
    locationId: v.id("locations"),
    month: v.string(),                        // YYYY-MM audited
    auditedOn: v.string(),                    // YYYY-MM-DD
    entriesReviewed: v.number(),
    allComplete: v.boolean(),
    storageSecure: v.boolean(),
    findings: v.optional(v.string()),
    auditorId: v.id("users"),
    auditorName: v.string(),
    secondAuditorName: v.string(),
    recordedAt: v.string(),
  }).index("by_location_and_month", ["locationId", "month"]),

  // Written designation of who is in charge while the administrator is away (R432-270-7)
  acting_administrators: defineTable({
    locationId: v.id("locations"),
    actingUserId: v.id("users"),
    actingName: v.string(),
    actingTitle: v.optional(v.string()),
    actingPhone: v.optional(v.string()),
    absentName: v.string(),                 // the administrator who is away
    startDate: v.string(),                  // YYYY-MM-DD
    endDate: v.string(),                    // YYYY-MM-DD
    reason: v.optional(v.string()),
    designatedById: v.id("users"),
    designatedByName: v.string(),
    designatedAt: v.string(),               // ISO
    revokedAt: v.optional(v.string()),
    revokedByName: v.optional(v.string()),
  }).index("by_location_and_end", ["locationId", "endDate"]),

  // Emergency call down list for a community, called in `order` within each section
  call_list_entries: defineTable({
    locationId: v.id("locations"),
    section: callSectionValidator,
    order: v.number(),
    name: v.string(),
    role: v.optional(v.string()),
    phone: v.string(),
    altPhone: v.optional(v.string()),
    notes: v.optional(v.string()),
    userId: v.optional(v.id("users")),     // linked staff member, if any
    updatedAt: v.string(),
    updatedByName: v.string(),
  }).index("by_location_and_section_and_order", ["locationId", "section", "order"]),

  // Employee handbook, policies and procedures. No locationId = applies to every community.
  policies: defineTable({
    locationId: v.optional(v.id("locations")),
    kind: policyKindValidator,
    category: v.string(),
    number: v.optional(v.string()),          // e.g. "MED-04"
    title: v.string(),
    body: v.string(),
    storageId: v.optional(v.id("_storage")), // attached PDF / Word file
    fileName: v.optional(v.string()),
    version: v.number(),
    effectiveDate: v.string(),               // YYYY-MM-DD
    requiresAck: v.boolean(),
    audience: v.optional(v.array(permissionRoleValidator)), // empty/unset = all staff
    archived: v.boolean(),
    changeNote: v.optional(v.string()),      // what changed in this version
    updatedAt: v.string(),
    updatedByName: v.string(),
  }).index("by_location_and_archived", ["locationId", "archived"]),

  // One row per staff member per policy version they read and acknowledged
  policy_acks: defineTable({
    policyId: v.id("policies"),
    version: v.number(),
    userId: v.id("users"),
    userName: v.string(),
    acknowledgedAt: v.string(),
  })
    .index("by_policy_and_version", ["policyId", "version"])
    .index("by_user_and_policy", ["userId", "policyId"]),

  // Pages a person starred to pin at the top of their menu (capped, see navFavoritesLogic)
  nav_favorites: defineTable({
    userId: v.id("users"),
    paths: v.array(v.string()),
    updatedAt: v.string(),                    // ISO
  }).index("by_user", ["userId"]),

  // Reports from the App Improvement Research Agent (convex/improvementResearch.ts)
  improvement_research: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    report: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // Future Teller agent: who turned on the daily fortune. Only a signed-in user can turn it on for themselves.
  future_teller_subscriptions: defineTable({
    userId: v.id("users"),
    enabled: v.boolean(),
    updatedAt: v.string(), // ISO
  })
    .index("by_user", ["userId"])
    .index("by_enabled", ["enabled"]),

  // Future Teller agent: one row per run, private to the user it was for
  future_readings: defineTable({
    userId: v.id("users"),
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    reading: v.union(v.string(), v.null()),   // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_user_and_started", ["userId", "startedAt"])
    .index("by_user_and_status", ["userId", "status"]),

  // Tech Support Resolver agent: one row per issue a signed-in staff member submits, with the saved answer
  tech_support_requests: defineTable({
    userId: v.id("users"),
    issue: v.string(),
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    createdAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    answer: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_user_and_created_at", ["userId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  // Daily Tech Support digest: the scheduled job's review of the past day's issues (leaders only)
  tech_support_digests: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    issueCount: v.number(),
    digest: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()),
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // One row: whether the weekly research run is on, and which signed-in leader turned it on
  improvement_research_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // Rules And Regulation Chief agent: one row per run (scheduled or by hand), with the saved briefing
  regulation_watch: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    briefing: v.union(v.string(), v.null()),  // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // One row: whether the weekly regulation check is on, and which signed-in leader turned it on
  regulation_watch_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // Dietetics And Food Services Advisor agent: one row per run (scheduled or by hand), with the saved briefing
  dietetics_reviews: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    briefing: v.union(v.string(), v.null()),  // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // One row: whether the weekly dietary review is on, and which signed-in user turned it on
  dietetics_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // Human Resources Assistant: one row per run (scheduled or by hand), with the saved HR briefing
  hr_assistant_reports: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    report: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // One row: whether the weekly HR briefing is on, and which signed-in leader turned it on
  hr_assistant_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // Social Media Content Assistant: one row per run (weekly or by hand), with the saved content plan
  social_media_plans: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    plan: v.union(v.string(), v.null()),      // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
    // Marketing director review: set to needs_review once a draft arrives
    review: v.optional(v.union(
      v.literal("needs_review"), v.literal("changes_requested"), v.literal("approved"), v.literal("posted"),
    )),
    finalPost: v.optional(v.string()),        // the edited, ready-to-copy version
    reviewNote: v.optional(v.string()),
    reviewedByName: v.optional(v.string()),
    reviewedAt: v.optional(v.string()),       // ISO
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"])
    .index("by_review_and_started_at", ["review", "startedAt"]),

  // One row: whether the weekly content plan is on, and which signed-in person turned it on
  social_media_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // Resident Checker agent: one row per run (daily or by hand), with the saved report
  resident_checks: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    residentCount: v.number(),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    report: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // Maintenance And Building Supervisor agent: one row per run (daily or by hand) per community, with the saved report
  maintenance_supervisor_reviews: defineTable({
    locationId: v.id("locations"),
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    openOrderCount: v.number(),
    taskCount: v.number(),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    report: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_location_and_status", ["locationId", "status"])
    .index("by_location_and_started_at", ["locationId", "startedAt"]),

  // One row per community: whether the daily maintenance review is on, and which signed-in lead turned it on
  maintenance_supervisor_settings: defineTable({
    locationId: v.id("locations"),
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  })
    .index("by_location", ["locationId"])
    .index("by_enabled", ["enabled"]),

  // One row: whether the daily resident check is on, and which signed-in leader turned it on
  resident_check_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),

  // State Officer and Surveyor Research Assistant: one row per run (scheduled or by hand), with the saved report
  surveyor_research: defineTable({
    runId: v.string(),
    threadId: v.string(),
    status: v.union(
      v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"), v.literal("capped"),
    ),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    requestedBy: v.optional(v.id("users")),
    requestedByName: v.optional(v.string()),
    startedAt: v.string(),                    // ISO
    finishedAt: v.optional(v.string()),       // ISO
    report: v.union(v.string(), v.null()),    // Markdown reply
    errorCode: v.union(v.string(), v.null()), // agent error code; the page maps it to a friendly sentence
    cappedReason: v.union(v.string(), v.null()),
    credits: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_status", ["status"])
    .index("by_started_at", ["startedAt"]),

  // One row: whether the weekly surveyor research is on, and which signed-in leader turned it on
  surveyor_research_settings: defineTable({
    enabled: v.boolean(),
    updatedBy: v.id("users"),
    updatedByName: v.optional(v.string()),
    updatedAt: v.string(),                    // ISO
  }),
});
