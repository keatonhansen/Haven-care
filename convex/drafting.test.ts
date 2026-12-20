import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { HOURLY_LIMIT } from "./assistantLogic";
import { checkText, handoffFacts, parseIncidentDraft, plainText } from "./draftingLogic";
import type { HandoffReport } from "./handoff";

describe("drafting logic", () => {
  it("reads Claude's incident JSON, even wrapped in a code fence", () => {
    const d = parseIncidentDraft('```json\n{"description":" Found on floor. ","immediateAction":"Vitals taken","missing":["Time?", "", 3]}\n```');
    expect(d).toEqual({ description: "Found on floor.", immediateAction: "Vitals taken", followUpNotes: "", missing: ["Time?"] });
    expect(parseIncidentDraft("no json here")).toBeNull();
    expect(parseIncidentDraft('{"description":""}')).toBeNull();
    expect(parseIncidentDraft("{bad json}")).toBeNull();
  });

  it("checks typed input and strips markdown", () => {
    expect(checkText("  ", 10, "empty").ok).toBe(false);
    expect(checkText("x".repeat(11), 10, "empty").ok).toBe(false);
    expect(checkText(" hi ", 10, "empty")).toEqual({ ok: true, value: "hi" });
    expect(plainText("## Watch\n**Jane** is tired\n* item")).toBe("Watch\nJane is tired\n- item");
  });

  it("lists only flagged handoff sections", () => {
    const empty = {
      incidents: [], vitals: [], prnDoses: [], refusedMeds: [], missedCare: [], workOrders: [], appointments: [], clinicalWatch: [], overdueReviews: [],
    } as unknown as HandoffReport;
    expect(handoffFacts(empty)).toBe("Nothing was flagged during this shift.");
    const withVitals = { ...empty, vitals: [{ residentName: "Jane Doe", unitNumber: "104", flags: ["O2 89%"] }] } as unknown as HandoffReport;
    expect(handoffFacts(withVitals)).toBe("Vitals out of range:\n- Jane Doe (unit 104): O2 89%");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "dining", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await make("nurse", "nursing", a);
  const cook = await make("cook", "dining", a);
  const other = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Xena", lastName: "Other", stage: "moved_in", locationId: b, createdBy: nurse.id }));
  const mine = await t.run((ctx) => ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: a, createdBy: nurse.id }));
  return { a, b, nurse, cook, other, mine };
}

describe("drafting access", () => {
  it("needs the same access as writing the record by hand", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cook, mine } = await setup(t);
    await expect(nurse.identity.mutation(internal.drafting.begin, { kind: "handoff" })).resolves.toBeTruthy();
    await expect(nurse.identity.mutation(internal.drafting.begin, { kind: "clinical_summary", leadId: mine })).resolves.toBeTruthy();
    await expect(cook.identity.mutation(internal.drafting.begin, { kind: "handoff" })).rejects.toThrow(/write this record/);
    await expect(cook.identity.mutation(internal.drafting.begin, { kind: "clinical_summary", leadId: mine })).rejects.toThrow(/write this record/);
    // Tidying a note only needs Claude access
    await expect(cook.identity.mutation(internal.drafting.begin, { kind: "care_note" })).resolves.toBeTruthy();
  });

  it("never drafts for another community's resident", async () => {
    const t = convexTest(schema, modules);
    const { nurse, other, b } = await setup(t);
    await expect(nurse.identity.mutation(internal.drafting.begin, { kind: "clinical_summary", leadId: other })).rejects.toThrow(/community/);
    await expect(nurse.identity.mutation(internal.drafting.begin, { kind: "handoff", locationId: b })).rejects.toThrow(/community/);
  });

  it("shares the hourly limit and logs clinical drafts", async () => {
    const t = convexTest(schema, modules);
    const { nurse, mine } = await setup(t);
    await nurse.identity.mutation(internal.drafting.begin, { kind: "clinical_summary", leadId: mine });
    const logs = await t.run((ctx) => ctx.db.query("audit_logs").take(10));
    expect(logs.some((l) => l.leadId === mine && l.resourceType === "ai_assistant")).toBe(true);

    await t.run(async (ctx) => {
      const row = await ctx.db.query("assistant_usage").first();
      await ctx.db.patch(row!._id, { count: HOURLY_LIMIT });
    });
    await expect(nurse.identity.mutation(internal.drafting.begin, { kind: "care_note" })).rejects.toThrow(/this hour/);
  });
});
