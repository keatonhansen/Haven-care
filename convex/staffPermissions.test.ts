import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { can } from "./permissionGuard";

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
    admin2: await make("adm2", "admin", a),
    cnaA: await make("cnaA", "cna", a),
    cnaB: await make("cnaB", "cna", b),
    nurse: await make("nurse", "nursing", a),
  };
}

const canEditEvac = (t: ReturnType<typeof convexTest>, userId: Id<"users">) =>
  t.run(async (ctx) => can(ctx, await ctx.db.get("users", userId), "evacuation", "edit"));

const future = () => new Date(Date.now() + 86_400_000).toISOString();

describe("individual staff permissions", () => {
  it("a personal grant lifts one person above their role, and removing it restores the role", async () => {
    const t = convexTest(schema, modules);
    const { admin, cnaA, cnaB } = await setup(t);
    expect(await canEditEvac(t, cnaA.userId)).toBe(false);

    await admin.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, area: "evacuation", level: "edit", reason: "Senior CNA" });
    expect(await canEditEvac(t, cnaA.userId)).toBe(true);
    expect(await canEditEvac(t, cnaB.userId)).toBe(false); // others in the role are unchanged
    expect((await cnaA.identity.query(api.permissions.mine, {}))?.evacuation).toBe("edit");

    const access = await admin.identity.query(api.staffPermissions.forUser, { userId: cnaA.userId });
    const evac = access?.areas.find((x) => x.key === "evacuation");
    expect(evac?.override?.reason).toBe("Senior CNA");
    expect(evac?.roleLevel).toBe("view");

    await admin.identity.mutation(api.staffPermissions.remove, { userId: cnaA.userId, area: "evacuation" });
    expect(await canEditEvac(t, cnaA.userId)).toBe(false);
    const audit = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(audit.filter((l) => l.resourceType === "staff_permission")).toHaveLength(2);
  });

  it("a personal removal blocks one person even though their role allows it", async () => {
    const t = convexTest(schema, modules);
    const { admin, nurse } = await setup(t);
    expect(await canEditEvac(t, nurse.userId)).toBe(true);
    await admin.identity.mutation(api.staffPermissions.grant, { userId: nurse.userId, area: "evacuation", level: "view" });
    expect(await canEditEvac(t, nurse.userId)).toBe(false);
  });

  it("temporary access stops counting after its end date", async () => {
    const t = convexTest(schema, modules);
    const { admin, cnaA } = await setup(t);
    await admin.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, area: "evacuation", level: "edit", expiresAt: future() });
    expect(await canEditEvac(t, cnaA.userId)).toBe(true);
    // Move the end date into the past, as if time passed
    await t.run(async (ctx) => {
      const row = await ctx.db.query("staff_permissions").first();
      await ctx.db.patch(row!._id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    });
    expect(await canEditEvac(t, cnaA.userId)).toBe(false);
    await expect(
      admin.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, area: "evacuation", level: "edit", expiresAt: new Date(Date.now() - 1000).toISOString() }),
    ).rejects.toThrow(/future/);
  });

  it("only admins and corporate can grant, within their reach", async () => {
    const t = convexTest(schema, modules);
    const { admin, admin2, nurse, cnaA, cnaB, corp } = await setup(t);
    const grant = { area: "evacuation" as const, level: "edit" as const };
    await expect(nurse.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, ...grant })).rejects.toThrow(/administrators/);
    await expect(admin.identity.mutation(api.staffPermissions.grant, { userId: cnaB.userId, ...grant })).rejects.toThrow(/another community/);
    await expect(admin.identity.mutation(api.staffPermissions.grant, { userId: admin2.userId, area: "billing", level: "edit" })).rejects.toThrow(/corporate/);
    await expect(admin.identity.mutation(api.staffPermissions.grant, { userId: admin.userId, ...grant })).rejects.toThrow(/own access/);
    await expect(corp.identity.mutation(api.staffPermissions.grant, { userId: corp.userId, ...grant })).rejects.toThrow(/own access/);
    await expect(admin.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, area: "evacuation", level: "view" })).rejects.toThrow(/already gives/);
    expect(await admin.identity.query(api.staffPermissions.forUser, { userId: cnaB.userId })).toBeNull();
    expect(await admin.identity.query(api.staffPermissions.forUser, { userId: "not-an-id" })).toBeNull();
  });

  it("deactivated staff lose personal access too", async () => {
    const t = convexTest(schema, modules);
    const { admin, cnaA } = await setup(t);
    await admin.identity.mutation(api.staffPermissions.grant, { userId: cnaA.userId, area: "evacuation", level: "edit" });
    await t.run((ctx) => ctx.db.patch(cnaA.userId, { isActive: false }));
    expect(await canEditEvac(t, cnaA.userId)).toBe(false);
  });
});
