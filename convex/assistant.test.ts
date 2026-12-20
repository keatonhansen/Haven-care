import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { HOURLY_LIMIT, MAX_MESSAGE_CHARS, clampDays, cleanHistory, factLines, parseToolArgs, searchResidents } from "./assistantLogic";

describe("assistant logic", () => {
  it("requires the conversation to end with a real question", () => {
    expect(cleanHistory([]).ok).toBe(false);
    expect(cleanHistory([{ role: "user", content: "   " }]).ok).toBe(false);
    expect(cleanHistory([{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }]).ok).toBe(false);
    expect(cleanHistory([{ role: "user", content: "x".repeat(MAX_MESSAGE_CHARS + 1) }]).ok).toBe(false);
    const ok = cleanHistory(Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content: `m${i}` })).concat({ role: "user", content: " last " }));
    expect(ok.ok && ok.value.length).toBe(30);
    expect(ok.ok && ok.value[ok.value.length - 1].content).toBe("last");
  });

  it("finds residents by name, preferred name or unit", () => {
    const rs = [
      { name: "Jane Doe", preferredName: "Janie", unitNumber: "104" },
      { name: "Jane Smith", preferredName: null, unitNumber: "210" },
      { name: "Bob Lee", preferredName: null, unitNumber: "1040" },
    ];
    expect(searchResidents(rs, "jane").map((r) => r.name)).toEqual(["Jane Doe", "Jane Smith"]);
    expect(searchResidents(rs, "104").map((r) => r.name)).toEqual(["Jane Doe"]); // exact unit wins over 1040
    expect(searchResidents(rs, "Janie").map((r) => r.name)).toEqual(["Jane Doe"]);
    expect(searchResidents(rs, "nobody")).toEqual([]);
    expect(searchResidents(rs, "")).toHaveLength(3);
  });

  it("cleans tool input and output", () => {
    expect(parseToolArgs("not json")).toEqual({});
    expect(parseToolArgs('{"name":"Jane","days":"7"}')).toEqual({ name: "Jane", search: undefined, days: undefined });
    expect(clampDays(500, 7, 31)).toBe(31);
    expect(clampDays(undefined, 7, 31)).toBe(7);
    expect(clampDays(-3, 7, 31)).toBe(1);
    expect(factLines([["A", "x"], ["B", ""], ["C", undefined], ["D", 0]])).toBe("A: x\nD: 0");
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "dining", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await make("nurse", "nursing", a);
  const cook = await make("cook", "dining", a);
  const lead = await t.run((ctx) => ctx.db.insert("leads", {
    firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: a, unitNumber: "104",
    allergies: "Penicillin", diagnoses: "CHF", dietaryRestrictions: "Low sodium", createdBy: nurse.id,
  }));
  await t.run((ctx) => ctx.db.insert("leads", { firstName: "Xena", lastName: "Other", stage: "moved_in", locationId: b, createdBy: nurse.id }));
  await t.run((ctx) => ctx.db.insert("medications", { leadId: lead, name: "Lisinopril", dose: "10 mg", route: "oral", frequency: "Daily", type: "scheduled", timeWindows: ["morning"], isActive: true }));
  await t.run((ctx) => ctx.db.insert("incidents", {
    leadId: lead, locationId: a, residentName: "Jane Doe", incidentType: "fall", severity: "low", status: "open",
    incidentDate: new Date().toISOString().slice(0, 10), description: "Slid from chair", createdBy: nurse.id,
  }));
  return { a, b, nurse: nurse.identity, cook: cook.identity, nurseId: nurse.id, lead };
}

const tool = (who: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>, locationId: Id<"locations">, name: string, args: object) =>
  who.query(internal.assistantData.runTool, { locationId, tool: name, rawArgs: JSON.stringify(args) });

describe("assistant lookups", () => {
  it("hides clinical details and incidents from staff without access", async () => {
    const t = convexTest(schema, modules);
    const { a, nurse, cook } = await setup(t);

    const forNurse = await tool(nurse, a, "resident_details", { name: "104" });
    expect(forNurse.text).toContain("Lisinopril");
    expect(forNurse.text).toContain("CHF");
    expect(forNurse.residents).toHaveLength(1);

    const forCook = await tool(cook, a, "resident_details", { name: "Jane Doe" });
    expect(forCook.text).toContain("Low sodium");
    expect(forCook.text).toContain("Penicillin");
    expect(forCook.text).not.toContain("Lisinopril");
    expect(forCook.text).not.toContain("CHF");

    expect((await tool(nurse, a, "recent_incidents", {})).text).toContain("Slid from chair");
    expect((await tool(cook, a, "recent_incidents", {})).text).toMatch(/NO ACCESS/);
  });

  it("never reaches another community", async () => {
    const t = convexTest(schema, modules);
    const { b, nurse } = await setup(t);
    expect((await tool(nurse, b, "find_residents", {})).text).toMatch(/NO ACCESS/);
    await expect(nurse.mutation(internal.assistantData.start, { locationId: b })).rejects.toThrow(/community/);
  });

  it("limits questions per hour and respects the permission switch", async () => {
    const t = convexTest(schema, modules);
    const { nurse, nurseId } = await setup(t);
    await t.run((ctx) => ctx.db.insert("assistant_usage", { userId: nurseId, hour: new Date().toISOString().slice(0, 13), count: HOURLY_LIMIT }));
    await expect(nurse.mutation(internal.assistantData.start, {})).rejects.toThrow(/this hour/);

    await t.run((ctx) => ctx.db.insert("staff_permissions", { userId: nurseId, area: "ai_assistant", level: "none", updatedByName: "Admin", reason: "test", updatedAt: new Date().toISOString() }));
    await expect(nurse.mutation(internal.assistantData.start, {})).rejects.toThrow(/access to Claude/);
  });
});
