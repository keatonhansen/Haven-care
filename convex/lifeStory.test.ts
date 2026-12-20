import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { LIMITS, cleanSections, knowMeLines, mergeSuggestion, validateStory, validateSuggestion } from "./lifeStoryLogic";

describe("life story rules", () => {
  it("cleans, validates and merges", () => {
    expect(cleanSections({ hobbies: "  Gardening ", faith: "   " })).toEqual({ hobbies: "Gardening" });
    expect(validateStory("Bea", { hobbies: "x".repeat(LIMITS.section + 1) })).toMatch(/Hobbies/);
    expect(validateStory("x".repeat(LIMITS.preferredName + 1), {})).toMatch(/Preferred/);
    expect(validateSuggestion("  ")).toMatch(/write/);
    expect(mergeSuggestion("Loves jazz", "Also Elvis")).toEqual({ text: "Loves jazz\n\nAlso Elvis" });
    expect(mergeSuggestion(undefined, " Elvis ")).toEqual({ text: "Elvis" });
    expect(mergeSuggestion("x".repeat(LIMITS.section - 2), "toolong")).toHaveProperty("error");
  });

  it("builds the know-me card in card order", () => {
    const lines = knowMeLines({ history: "Born in Ohio", hobbies: "Bridge", whatMatters: "Her cat", comforts: "x".repeat(300) }, 50);
    expect(lines.map((l) => l.key)).toEqual(["whatMatters", "comforts", "hobbies"]);
    expect(lines[1].text.length).toBe(50);
    expect(lines[1].text.endsWith("…")).toBe(true);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const makeStaff = async (subject: string, role: "activities" | "nursing", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const staff = await makeStaff("act", "activities", locationId);
  const nurse = await makeStaff("nurse", "nursing", locationId);
  const outsider = await makeStaff("out", "activities", otherLocation);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Bea", lastName: "Hale", stage: "moved_in", locationId, createdBy: staff.id }));
  await t.run((ctx) => ctx.db.insert("family_access", {
    leadId, inviteEmail: "kid@example.com", name: "Sam Hale", relationship: "Son", accessLevel: "view", active: true, createdBy: staff.id,
  }));
  const family = t.withIdentity({ subject: "kid", name: "Sam", email: "kid@example.com" });
  const stranger = t.withIdentity({ subject: "stranger", name: "X", email: "x@example.com" });
  return { staff: staff.identity, nurse, outsider: outsider.identity, family, stranger, leadId };
}

describe("life story", () => {
  it("staff save the story and only their own community can see it", async () => {
    const t = convexTest(schema, modules);
    const { staff, outsider, leadId } = await setup(t);
    await staff.mutation(api.lifeStory.save, { leadId, preferredName: " Bea ", sections: { hobbies: "Bridge", faith: " " } });
    const view = await staff.query(api.lifeStory.forResident, { leadId });
    expect(view?.story?.preferredName).toBe("Bea");
    expect(view?.story?.sections).toEqual({ hobbies: "Bridge" });
    expect(await outsider.query(api.lifeStory.forResident, { leadId })).toBeNull();
    await expect(outsider.mutation(api.lifeStory.save, { leadId, sections: {} })).rejects.toThrow(/access|isn't in your community/);
  });

  it("family suggestions wait for approval, then append to the section", async () => {
    const t = convexTest(schema, modules);
    const { staff, nurse, family, stranger, leadId } = await setup(t);
    await staff.mutation(api.lifeStory.save, { leadId, sections: { favorites: "Lemon pie" } });

    const id = await family.mutation(api.lifeStory.familySuggest, { leadId, section: "favorites", text: "Frank Sinatra records" });
    await expect(stranger.mutation(api.lifeStory.familySuggest, { leadId, section: "favorites", text: "hi" })).rejects.toThrow(/access/);
    expect(await stranger.query(api.lifeStory.familyView, { leadId })).toBeNull();

    // Not in the story until approved, and the nurse was told
    let fam = await family.query(api.lifeStory.familyView, { leadId });
    expect(fam?.sections.favorites).toBe("Lemon pie");
    expect(fam?.mine[0].status).toBe("pending");
    const alerts = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", nurse.id)).collect());
    expect(alerts.map((a) => a.type)).toEqual(["life_story"]);

    await staff.mutation(api.lifeStory.approve, { id });
    await expect(staff.mutation(api.lifeStory.approve, { id })).rejects.toThrow(/already/);
    await expect(family.mutation(api.lifeStory.familyWithdraw, { id })).rejects.toThrow(/already/);
    fam = await family.query(api.lifeStory.familyView, { leadId });
    expect(fam?.sections.favorites).toBe("Lemon pie\n\nFrank Sinatra records");
    expect(fam?.mine[0].status).toBe("approved");

    const second = await family.mutation(api.lifeStory.familySuggest, { leadId, section: "dislikes", text: "Loud TV" });
    await staff.mutation(api.lifeStory.decline, { id: second, note: "Already noted elsewhere" });
    const view = await staff.query(api.lifeStory.forResident, { leadId });
    expect(view?.story?.sections.dislikes).toBeUndefined();
    expect(view?.pending).toHaveLength(0);

    const third = await family.mutation(api.lifeStory.familySuggest, { leadId, section: "faith", text: "Lutheran" });
    await family.mutation(api.lifeStory.familyWithdraw, { id: third });
    expect((await staff.query(api.lifeStory.forResident, { leadId }))?.pending).toHaveLength(0);
  });
});
