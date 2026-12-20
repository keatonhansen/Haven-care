// Fake data only. Run once on an empty deployment:  npx convex run seed:run
// It prints one invite code per role. Each tester signs up with any username and
// password, then enters a code to become that staff member.
import { internalMutation } from "./_generated/server";
import { addDays, localParts } from "./lib/core";
import { randomHex, sha256Hex } from "./lib/crypto";

type R = {
  firstName: string; lastName: string; preferredName?: string; room: string; status: "active" | "hospital";
  dateOfBirth: string; ssn: string; diagnoses: string[]; allergies: string[]; nkda: boolean; codeStatus: "full_code" | "dnr";
  physician: string; contact: [string, string, string];
  orders: { drug: string; strength: string; dose: string; route: string; times?: string[]; prn?: string; controlled?: boolean; instructions?: string }[];
};

// All names, numbers and conditions below are made up. SSNs use the never-issued 900 range.
const RESIDENTS: R[] = [
  { firstName: "Margaret", lastName: "Ellison", preferredName: "Peggy", room: "101", status: "active", dateOfBirth: "1936-03-14", ssn: "900-11-1001",
    diagnoses: ["Hypertension", "Osteoarthritis"], allergies: ["Penicillin"], nkda: false, codeStatus: "dnr", physician: "Dr. Alan Reyes",
    contact: ["Linda Ellison", "Daughter", "435-555-0101"],
    orders: [
      { drug: "Lisinopril", strength: "10 mg", dose: "1 tablet", route: "PO", times: ["08:00"], instructions: "Hold if SBP < 100" },
      { drug: "Acetaminophen", strength: "500 mg", dose: "2 tablets", route: "PO", prn: "Pain or fever" },
      { drug: "Calcium + Vitamin D", strength: "600 mg/400 IU", dose: "1 tablet", route: "PO", times: ["08:00", "17:00"] },
    ] },
  { firstName: "Harold", lastName: "Whitaker", room: "102", status: "active", dateOfBirth: "1941-07-02", ssn: "900-11-1002",
    diagnoses: ["Type 2 diabetes", "Chronic kidney disease stage 3"], allergies: [], nkda: true, codeStatus: "full_code", physician: "Dr. Alan Reyes",
    contact: ["Tom Whitaker", "Son", "435-555-0102"],
    orders: [
      { drug: "Metformin", strength: "500 mg", dose: "1 tablet", route: "PO", times: ["08:00", "18:00"], instructions: "With meals" },
      { drug: "Atorvastatin", strength: "20 mg", dose: "1 tablet", route: "PO", times: ["21:00"] },
      { drug: "Glucose gel", strength: "15 g", dose: "1 tube", route: "PO", prn: "Blood sugar below 70" },
    ] },
  { firstName: "Dorothy", lastName: "Nakamura", preferredName: "Dot", room: "103", status: "active", dateOfBirth: "1933-11-20", ssn: "900-11-1003",
    diagnoses: ["Alzheimer's disease, moderate", "Hypothyroidism"], allergies: ["Sulfa drugs", "Latex"], nkda: false, codeStatus: "dnr", physician: "Dr. Priya Shah",
    contact: ["Ken Nakamura", "Son", "435-555-0103"],
    orders: [
      { drug: "Donepezil", strength: "10 mg", dose: "1 tablet", route: "PO", times: ["21:00"] },
      { drug: "Levothyroxine", strength: "50 mcg", dose: "1 tablet", route: "PO", times: ["06:30"], instructions: "Empty stomach, 30 min before breakfast" },
      { drug: "Lorazepam", strength: "0.5 mg", dose: "1 tablet", route: "PO", prn: "Severe agitation", controlled: true },
    ] },
  { firstName: "Walter", lastName: "Brennan", room: "104", status: "active", dateOfBirth: "1939-05-09", ssn: "900-11-1004",
    diagnoses: ["Atrial fibrillation", "Congestive heart failure"], allergies: ["Aspirin"], nkda: false, codeStatus: "full_code", physician: "Dr. Priya Shah",
    contact: ["Ruth Brennan", "Wife", "435-555-0104"],
    orders: [
      { drug: "Apixaban", strength: "5 mg", dose: "1 tablet", route: "PO", times: ["08:00", "20:00"] },
      { drug: "Furosemide", strength: "20 mg", dose: "1 tablet", route: "PO", times: ["08:00"], instructions: "Weigh daily before dose" },
      { drug: "Metoprolol tartrate", strength: "25 mg", dose: "1 tablet", route: "PO", times: ["08:00", "20:00"], instructions: "Hold if HR < 55" },
    ] },
  { firstName: "Evelyn", lastName: "Castillo", room: "105", status: "active", dateOfBirth: "1944-01-30", ssn: "900-11-1005",
    diagnoses: ["Hip fracture, healing", "Chronic pain"], allergies: [], nkda: true, codeStatus: "full_code", physician: "Dr. Alan Reyes",
    contact: ["Maria Castillo", "Daughter", "435-555-0105"],
    orders: [
      { drug: "Oxycodone", strength: "5 mg", dose: "1 tablet", route: "PO", times: ["08:00", "20:00"], controlled: true },
      { drug: "Senna", strength: "8.6 mg", dose: "2 tablets", route: "PO", times: ["21:00"] },
      { drug: "Oxycodone", strength: "5 mg", dose: "1 tablet", route: "PO", prn: "Breakthrough pain 7/10 or higher", controlled: true },
    ] },
  { firstName: "Franklin", lastName: "Osei", preferredName: "Frank", room: "106", status: "active", dateOfBirth: "1937-09-12", ssn: "900-11-1006",
    diagnoses: ["Parkinson's disease", "Depression"], allergies: ["Codeine"], nkda: false, codeStatus: "full_code", physician: "Dr. Priya Shah",
    contact: ["Grace Osei", "Niece", "435-555-0106"],
    orders: [
      { drug: "Carbidopa/Levodopa", strength: "25/100 mg", dose: "1 tablet", route: "PO", times: ["07:00", "11:00", "15:00", "19:00"] },
      { drug: "Sertraline", strength: "50 mg", dose: "1 tablet", route: "PO", times: ["08:00"] },
      { drug: "Polyethylene glycol", strength: "17 g", dose: "1 capful in 8 oz water", route: "PO", prn: "No bowel movement in 2 days" },
    ] },
  { firstName: "Ruth", lastName: "Lindqvist", room: "107", status: "active", dateOfBirth: "1935-12-03", ssn: "900-11-1007",
    diagnoses: ["COPD", "Macular degeneration"], allergies: [], nkda: true, codeStatus: "dnr", physician: "Dr. Alan Reyes",
    contact: ["Erik Lindqvist", "Son", "435-555-0107"],
    orders: [
      { drug: "Tiotropium inhaler", strength: "18 mcg", dose: "1 inhalation", route: "Inhaled", times: ["09:00"] },
      { drug: "Albuterol inhaler", strength: "90 mcg", dose: "2 puffs", route: "Inhaled", prn: "Shortness of breath or wheezing" },
      { drug: "Prednisone", strength: "5 mg", dose: "1 tablet", route: "PO", times: ["08:00"] },
    ] },
  { firstName: "George", lastName: "Abernathy", room: "108", status: "hospital", dateOfBirth: "1942-08-25", ssn: "900-11-1008",
    diagnoses: ["Pneumonia (in hospital)", "Hypertension"], allergies: ["Shellfish", "Iodine contrast"], nkda: false, codeStatus: "full_code", physician: "Dr. Priya Shah",
    contact: ["Susan Abernathy", "Wife", "435-555-0108"],
    orders: [
      { drug: "Amlodipine", strength: "5 mg", dose: "1 tablet", route: "PO", times: ["08:00"] },
      { drug: "Omeprazole", strength: "20 mg", dose: "1 capsule", route: "PO", times: ["07:00"] },
      { drug: "Acetaminophen", strength: "325 mg", dose: "2 tablets", route: "PO", prn: "Pain or fever" },
    ] },
];

const STAFF = [
  { name: "Cora Corporate", role: "corporate" as const, title: "Regional Director" },
  { name: "Eve Director", role: "admin" as const, title: "Executive Director" },
  { name: "Nia Nurse", role: "nurse" as const, title: "Wellness Director (RN)" },
  { name: "Max MedTech", role: "med_tech" as const, title: "Med Tech" },
  { name: "Cal Caregiver", role: "caregiver" as const, title: "Caregiver" },
  { name: "Sam Sales", role: "sales" as const, title: "Sales Counselor" },
];

export const run = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("communities").first()) throw new Error("Already seeded. Seed only an empty deployment.");
    const timezone = "America/Denver";
    const communityId = await ctx.db.insert("communities", { name: "The Abbington, St. George, UT", timezone });
    // A second community so break-glass and cross-community rules can be tried.
    const otherId = await ctx.db.insert("communities", { name: "Red Cliffs Lodge (fake data)", timezone });
    // A no-login "seed" user owns the starting orders.
    const seedUser = await ctx.db.insert("users", { name: "Seed Data", active: false });
    const today = localParts(Date.now(), timezone).date;
    const start = addDays(today, -14);

    for (const r of RESIDENTS) {
      const residentId = await ctx.db.insert("residents", {
        communityId, firstName: r.firstName, lastName: r.lastName, preferredName: r.preferredName, room: r.room, status: r.status,
        dateOfBirth: r.dateOfBirth, ssn: r.ssn, diagnoses: r.diagnoses, allergies: r.allergies, nkda: r.nkda, codeStatus: r.codeStatus,
        physician: r.physician, emergencyContacts: [{ name: r.contact[0], relation: r.contact[1], phone: r.contact[2] }],
      });
      for (const o of r.orders) {
        await ctx.db.insert("medOrders", {
          residentId, drug: o.drug, strength: o.strength, dose: o.dose, route: o.route, prn: !!o.prn, times: o.times ?? [],
          prnIndication: o.prn, startDate: start, prescriber: r.physician, instructions: o.instructions, controlled: !!o.controlled,
          createdBy: seedUser, createdAt: Date.now(),
        });
      }
    }
    await ctx.db.insert("residents", {
      communityId: otherId, firstName: "Agnes", lastName: "Holloway", room: "12", status: "active", dateOfBirth: "1938-02-17", ssn: "900-22-2001",
      diagnoses: ["Hypertension"], allergies: [], nkda: true, codeStatus: "full_code", physician: "Dr. Priya Shah", emergencyContacts: [],
    });

    const codes: Record<string, string> = {};
    for (const s of STAFF) {
      const code = randomHex(6).toUpperCase();
      await ctx.db.insert("staffInvites", {
        codeHash: await sha256Hex(code), name: s.name, role: s.role, title: s.title,
        communityId: s.role === "corporate" ? undefined : communityId,
        createdBy: seedUser, expiresAt: Date.now() + 30 * 24 * 3600_000,
      });
      codes[`${s.name} (${s.role})`] = code;
    }
    return { inviteCodes: codes, note: "Sign up with any username + password, then enter one code per account. Codes work once and expire in 30 days." };
  },
});
