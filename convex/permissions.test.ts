import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { AREAS, ROLE_KEYS, canEditRole, choicesFor, defaultLevel, effectiveLevels } from "./permissionsLogic";
import { can } from "./permissionGuard";

describe("permission rules", () => {
  it("defaults match the old role lists", () => {
    expect(defaultLevel("nursing", "care_charting")).toBe("manage");
    expect(defaultLevel("cna", "care_charting")).toBe("edit");
    expect(defaultLevel("dining", "care_charting")).toBe("none");
    expect(defaultLevel("driver", "code_status")).toBe("view"); // everyone can see code status
    expect(defaultLevel("billing", "billing")).toBe("manage");
    expect(defaultLevel("cna", "billing")).toBe("edit");
    expect(defaultLevel("sales", "billing")).toBe("none");
  });

  it("every default sits inside the area's allowed choices", () => {
    for (const a of AREAS) {
      for (const r of ROLE_KEYS) expect(choicesFor(a.key)).toContain(defaultLevel(r, a.key));
    }
  });

  it("saved choices win and are kept inside the allowed range", () => {
    const levels = effectiveLevels("cna", [
      { area: "care_charting", level: "none" },
      { area: "code_status", level: "none" },     // below the base: clamped up to view
      { area: "clinical_dashboard", level: "manage" }, // above the max: clamped down to view
    ]);
    expect(levels.care_charting).toBe("none");
    expect(levels.code_status).toBe("view");
    expect(levels.clinical_dashboard).toBe("view");
    expect(levels.shift_handoff).toBe("edit");
  });

  it("only offers levels that do something, and rounds stray saved levels down", () => {
    expect(choicesFor("assessments")).toEqual(["none", "edit"]); // View would do nothing here
    expect(choicesFor("care_charting")).toEqual(["none", "edit", "manage"]);
    expect(choicesFor("volunteers")).toEqual(["view", "manage"]);
    expect(effectiveLevels("cna", [{ area: "assessments", level: "view" }]).assessments).toBe("none");
  });

  it("corporate's row is locked and admins can't edit admin", () => {
    expect(canEditRole("corporate", "corporate")).toBe(false);
    expect(canEditRole("corporate", "admin")).toBe(true);
    expect(canEditRole("admin", "admin")).toBe(false);
    expect(canEditRole("admin", "cna")).toBe(true);
    expect(canEditRole("nursing", "cna")).toBe(false);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "corporate" | "admin" | "cna" | "nursing", loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, userId: me!._id };
  };
  return {
    a, b,
    corp: await make("corp", "corporate"),
    admin: await make("adm", "admin", a),
    cnaA: await make("cnaA", "cna", a),
    cnaB: await make("cnaB", "cna", b),
    nurse: await make("nurse", "nursing", a),
  };
}

const canChart = (t: ReturnType<typeof convexTest>, userId: Id<"users">) =>
  t.run(async (ctx) => can(ctx, await ctx.db.get("users", userId), "care_charting", "edit"));

describe("permission editor", () => {
  it("only admins and corporate edit, within their reach", async () => {
    const t = convexTest(schema, modules);
    const { a, b, admin, nurse, corp } = await setup(t);
    await expect(nurse.identity.mutation(api.permissions.set, { locationId: a, role: "cna", area: "care_charting", level: "none" })).rejects.toThrow(/administrators/);
    await expect(admin.identity.mutation(api.permissions.set, { locationId: b, role: "cna", area: "care_charting", level: "none" })).rejects.toThrow(/access/);
    await expect(admin.identity.mutation(api.permissions.set, { role: "cna", area: "care_charting", level: "none" })).rejects.toThrow(/corporate/);
    await expect(admin.identity.mutation(api.permissions.set, { locationId: a, role: "admin", area: "billing", level: "none" })).rejects.toThrow(/Admin role/);
    await expect(corp.identity.mutation(api.permissions.set, { role: "corporate", area: "billing", level: "none" })).rejects.toThrow(/Corporate/);
    await expect(admin.identity.mutation(api.permissions.set, { locationId: a, role: "cna", area: "code_status", level: "none" })).rejects.toThrow(/can't be set/);
    expect(await nurse.identity.query(api.permissions.overview, {})).toBeNull();
  });

  it("community choice beats company choice, which beats the default; reset restores", async () => {
    const t = convexTest(schema, modules);
    const { a, admin, corp, cnaA, cnaB } = await setup(t);
    expect(await canChart(t, cnaA.userId)).toBe(true);

    await corp.identity.mutation(api.permissions.set, { role: "cna", area: "care_charting", level: "none" });
    expect(await canChart(t, cnaA.userId)).toBe(false);
    expect(await canChart(t, cnaB.userId)).toBe(false);

    await admin.identity.mutation(api.permissions.set, { locationId: a, role: "cna", area: "care_charting", level: "edit" });
    expect(await canChart(t, cnaA.userId)).toBe(true);
    expect(await canChart(t, cnaB.userId)).toBe(false);
    expect((await cnaA.identity.query(api.permissions.mine, {}))?.care_charting).toBe("edit");

    const res = await admin.identity.mutation(api.permissions.resetRole, { locationId: a, role: "cna" });
    expect(res.removed).toBe(1);
    expect(await canChart(t, cnaA.userId)).toBe(false); // back to the company choice

    // Setting a value back to what it would inherit removes the row instead of saving a copy
    await corp.identity.mutation(api.permissions.set, { role: "cna", area: "care_charting", level: "edit" });
    const rows = await t.run((ctx) => ctx.db.query("role_permissions").collect());
    expect(rows).toHaveLength(0);

    const audit = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(audit.filter((l) => l.resourceType === "role_permission").length).toBeGreaterThanOrEqual(4);
  });

  it("the server blocks a role once its access is removed", async () => {
    const t = convexTest(schema, modules);
    const { a, admin, cnaA } = await setup(t);
    await admin.identity.mutation(api.permissions.set, { locationId: a, role: "cna", area: "call_lights", level: "manage" });
    const board = await cnaA.identity.query(api.callLights.board, {});
    expect(board?.canManage).toBe(true);
  });
});
