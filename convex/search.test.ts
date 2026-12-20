import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";
import { matchScore, topMatches } from "./searchLogic";

describe("search matching", () => {
  it("needs every typed word and ranks name starts highest", () => {
    expect(matchScore("jane", "Jane Doe")).toBe(3);
    expect(matchScore("doe j", "Jane Doe")).toBe(2);
    expect(matchScore("an", "Jane Doe")).toBe(1);
    expect(matchScore("jane 12", "Jane Doe", ["unit 12"])).toBe(1);
    expect(matchScore("jane smith", "Jane Doe")).toBeNull();
    expect(matchScore("   ", "Jane Doe")).toBeNull();
  });

  it("keeps the best matches first and stable for ties", () => {
    const out = topMatches([{ item: "a", score: 1 }, { item: "b", score: 3 }, { item: "c", score: 1 }], 2);
    expect(out).toEqual(["b", "a"]);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const home = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const other = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, name: string, role: "nursing" | "housekeeper" | "corporate", loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc, title: role === "nursing" ? "Night Nurse" : undefined }));
    return identity;
  };
  const nurse = await make("nurse", "Nora Hale", "nursing", home);
  const housekeeper = await make("hk", "Hank Moss", "housekeeper", home);
  const corporate = await make("corp", "Cora Lee", "corporate");
  await make("far", "Nora Far", "nursing", other);
  await t.run(async (ctx) => {
    const createdBy = (await ctx.db.query("users").first())!._id;
    await ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: home, unitNumber: "12", createdBy });
    await ctx.db.insert("leads", { firstName: "Janet", lastName: "Prospect", stage: "tour", locationId: home, phone: "555-0100", createdBy });
    await ctx.db.insert("leads", { firstName: "Jane", lastName: "Elsewhere", stage: "moved_in", locationId: other, createdBy });
  });
  return { nurse, housekeeper, corporate, home, other };
}

const titles = (rows: { title: string }[]) => rows.map((r) => r.title).sort();

describe("global search", () => {
  it("only finds people in the searcher's own community", async () => {
    const t = convexTest(schema, modules);
    const { nurse } = await setup(t);
    const jane = await nurse.query(api.search.globalSearch, { q: "jan" });
    expect(titles(jane)).toEqual(["Jane Doe", "Janet Prospect"]);
    // The resident ranks above the prospect
    expect(jane[0].type).toBe("resident");

    const staff = await nurse.query(api.search.globalSearch, { q: "nora" });
    expect(staff.map((r) => [r.type, r.title])).toEqual([["staff", "Nora Hale"]]);
    expect(staff[0].subtitle).toContain("Night Nurse");
  });

  it("returns nothing for a community the searcher can't open", async () => {
    const t = convexTest(schema, modules);
    const { nurse, other } = await setup(t);
    const rows = await nurse.query(api.search.globalSearch, { q: "jane", locationId: other });
    expect(rows).toEqual([]);
    expect(titles(await nurse.query(api.search.globalSearch, { q: "jane" }))).toEqual(["Jane Doe", "Janet Prospect"]);
  });

  it("keeps prospects and phone numbers out of operations-only roles", async () => {
    const t = convexTest(schema, modules);
    const { housekeeper } = await setup(t);
    expect(titles(await housekeeper.query(api.search.globalSearch, { q: "jan" }))).toEqual(["Jane Doe"]);
    expect(await housekeeper.query(api.search.globalSearch, { q: "555-0100" })).toEqual([]);
  });

  it("lets corporate search everywhere or one community", async () => {
    const t = convexTest(schema, modules);
    const { corporate, other } = await setup(t);
    expect(titles(await corporate.query(api.search.globalSearch, { q: "jane" }))).toEqual(["Jane Doe", "Jane Elsewhere", "Janet Prospect"]);
    expect(titles(await corporate.query(api.search.globalSearch, { q: "jane", locationId: other }))).toEqual(["Jane Elsewhere"]);
  });

  it("returns nothing when signed out", async () => {
    const t = convexTest(schema, modules);
    await setup(t);
    expect(await t.query(api.search.globalSearch, { q: "jane" })).toEqual([]);
  });
});

describe("resident links", () => {
  it("lists related records only for residents the person can see", async () => {
    const t = convexTest(schema, modules);
    const { nurse, housekeeper } = await setup(t);
    const [here, away] = await t.run(async (ctx) => {
      const rows = await ctx.db.query("leads").collect();
      return [rows.find((r) => r.lastName === "Doe")!._id, rows.find((r) => r.lastName === "Elsewhere")!._id];
    });
    const now = new Date().toISOString();
    const links = await nurse.query(api.residentLinks.forResident, { leadId: here, now });
    const keys = links!.map((l) => l.key);
    expect(keys).toEqual(expect.arrayContaining(["code_status", "tasks", "work_orders"]));
    expect(links!.find((l) => l.key === "code_status")!.value).toBe("Not on file");

    // A housekeeper has no incident access by default, so that link is left out
    const hk = await housekeeper.query(api.residentLinks.forResident, { leadId: here, now });
    expect(hk!.map((l) => l.key)).not.toContain("incidents");

    expect(await nurse.query(api.residentLinks.forResident, { leadId: away, now })).toBeNull();
    expect(await nurse.query(api.residentLinks.forResident, { leadId: "not-an-id", now })).toBeNull();
  });
});
