import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel.d.ts";

// Role label map
const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  sales: "Sales",
  nursing: "Nursing",
  billing: "Billing",
  maintenance: "Maintenance",
  front_desk: "Front Desk",
  cna: "CNA",
  med_tech: "Med Tech",
  dining: "Dining",
  housekeeper: "Housekeeper",
  driver: "Driver",
  activities: "Activities",
  clinical: "Clinical",
  marketing: "Marketing",
  scheduling: "Scheduling",
};

type LeadRole = NonNullable<Doc<"users">["role"]>;

// What each role cares about for a new move-in
function buildRoleMessage(role: LeadRole, resident: Doc<"leads">): { title: string; body: string } | null {
  const name = resident.preferredName ?? resident.firstName;
  const fullName = `${resident.firstName} ${resident.lastName}`;
  const unit = resident.unitNumber ? `Room ${resident.unitNumber}` : "room TBD";
  const moveIn = resident.moveInDate ?? "date TBD";

  switch (role) {
    case "front_desk":
      return {
        title: `New move-in: ${fullName}`,
        body: [
          `Room: ${unit} | Move-in: ${moveIn}`,
          resident.chalkName ? `Chalk sign: "${resident.chalkName}"` : `Chalk sign: use "${resident.firstName}"`,
          resident.shirtSize ? `Shirt size: ${resident.shirtSize}` : "Shirt size: not set — please check with admissions",
          resident.preferredName ? `Goes by: ${resident.preferredName}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "cna":
      return {
        title: `New resident arriving: ${name}`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.careLevel ? `Care level: ${resident.careLevel}` : null,
          resident.mobilityAids ? `Mobility: ${resident.mobilityAids}` : null,
          resident.allergies ? `Allergies: ${resident.allergies}` : null,
          resident.dietaryRestrictions ? `Diet: ${resident.dietaryRestrictions}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "med_tech":
      return {
        title: `New resident: ${name} — medication setup needed`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.primaryPhysician ? `Physician: ${resident.primaryPhysician}` : null,
          resident.allergies ? `Allergies: ${resident.allergies}` : null,
          resident.careLevel ? `Care level: ${resident.careLevel}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "nursing":
    case "clinical":
      return {
        title: `New resident: ${name} — clinical intake`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.careLevel ? `Care level: ${resident.careLevel}` : null,
          resident.primaryPhysician ? `Physician: ${resident.primaryPhysician}` : null,
          resident.mobilityAids ? `Mobility: ${resident.mobilityAids}` : null,
          resident.allergies ? `Allergies: ${resident.allergies}` : null,
          resident.dietaryRestrictions ? `Diet: ${resident.dietaryRestrictions}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "dining":
      return {
        title: `New resident joining dining: ${name}`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.dietaryRestrictions ? `Dietary restrictions: ${resident.dietaryRestrictions}` : "No dietary restrictions on file",
          resident.allergies ? `Allergies: ${resident.allergies}` : "No allergies on file",
        ].filter(Boolean).join(" · "),
      };

    case "housekeeper":
      return {
        title: `Prepare room for new resident: ${name}`,
        body: `${unit} needs to be prepared. Move-in: ${moveIn}. Please ensure the room is fully cleaned and set up.`,
      };

    case "driver":
      return {
        title: `New resident: ${name} — transport needs`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.transportNeeds ? `Transport notes: ${resident.transportNeeds}` : "No transport needs specified — confirm with resident upon arrival",
          resident.mobilityAids ? `Mobility: ${resident.mobilityAids}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "activities":
      return {
        title: `Welcome new resident: ${name}`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.hobbies ? `Interests: ${resident.hobbies}` : "No interests on file — please introduce yourself and learn what they enjoy",
          resident.careLevel ? `Care level: ${resident.careLevel}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "maintenance":
      return {
        title: `New move-in: ${name} — room check`,
        body: `Please do a pre-move-in walkthrough of ${unit}. Move-in: ${moveIn}. Check for any issues to address before arrival.`,
      };

    case "billing":
      return {
        title: `New resident: ${name} — billing setup`,
        body: [
          `${unit} | Move-in: ${moveIn}`,
          resident.insuranceInfo ? `Insurance: ${resident.insuranceInfo}` : "Insurance info not on file — follow up with admissions",
          resident.careLevel ? `Care level: ${resident.careLevel}` : null,
        ].filter(Boolean).join(" · "),
      };

    case "scheduling":
      return {
        title: `New resident on schedule: ${name}`,
        body: `${unit} | Move-in: ${moveIn}. Please add ${fullName} to all relevant care and activity schedules.`,
      };

    case "marketing":
      return {
        title: `New move-in: ${fullName}`,
        body: `${fullName} has moved into ${unit} on ${moveIn}. Great news for occupancy!`,
      };

    case "sales":
      return {
        title: `Move-in complete: ${fullName}`,
        body: `${fullName} has officially moved into ${unit}. Move-in date: ${moveIn}.`,
      };

    case "admin":
      return {
        title: `New move-in: ${fullName}`,
        body: `${fullName} has moved into ${unit} on ${moveIn}. Care level: ${resident.careLevel ?? "not set"}.`,
      };

    default:
      return null;
  }
}

export const broadcastMoveIn = internalMutation({
  args: { leadId: v.id("leads") },
  handler: async (ctx: MutationCtx, args) => {
    const resident = await ctx.db.get(args.leadId);
    if (!resident) return;

    const allUsers = await ctx.db.query("users").collect();

    for (const staffMember of allUsers) {
      const role = staffMember.role;
      if (!role) continue;

      const message = buildRoleMessage(role, resident);
      if (!message) continue;

      await ctx.db.insert("notifications", {
        userId: staffMember._id,
        type: "move_in",
        title: message.title,
        body: message.body,
        leadId: args.leadId,
      });
    }
  },
});
