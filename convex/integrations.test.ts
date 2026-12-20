import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { cleanDetails, describeChanges, nextStep, statusOf } from "./integrationsLogic";

const base = { apiAccess: "unknown" as const, baaSigned: false, enabled: true };

describe("integration status", () => {
  it("walks from not set up to ready, with a next step at each stage", () => {
    expect(statusOf("pharmacy", null)).toBe("not_set_up");
    const named = { ...base, vendorName: "Omnicare" };
    expect(statusOf("pharmacy", named)).toBe("in_progress");
    expect(nextStep("pharmacy", named)).toMatch(/Ask Omnicare/);
    const yes = { ...named, apiAccess: "yes" as const };
    expect(statusOf("pharmacy", yes)).toBe("in_progress");
    expect(nextStep("pharmacy", yes)).toMatch(/business associate/);
    expect(statusOf("pharmacy", { ...yes, baaSigned: true })).toBe("ready");
    // Vendors don't handle health information, so no agreement is needed
    expect(statusOf("vendors", { ...base, vendorName: "Medline", apiAccess: "yes" })).toBe("ready");
  });

  it("off, errors and fallback win over setup progress", () => {
    const ready = { ...base, vendorName: "QuickBooks", apiAccess: "yes" as const, baaSigned: true };
    expect(statusOf("billing", { ...ready, enabled: false })).toBe("off");
    expect(statusOf("billing", { ...ready, lastSyncAt: "2026-11-01T00:00:00Z", lastError: "Timed out" })).toBe("error");
    expect(statusOf("billing", { ...ready, lastSyncAt: "2026-11-01T00:00:00Z" })).toBe("connected");
    expect(statusOf("billing", { ...ready, apiAccess: "no" })).toBe("fallback");
  });

  it("cleans and validates details", () => {
    expect(cleanDetails({ vendorName: "  QB ", apiAccess: "yes", baaSigned: false })).toEqual({
      ok: true, value: { vendorName: "QB", apiAccess: "yes", baaSigned: false, contactName: undefined, contactEmail: undefined, notes: undefined },
    });
    expect(cleanDetails({ vendorName: "QB", contactEmail: "nope", apiAccess: "yes", baaSigned: false }).ok).toBe(false);
    expect(cleanDetails({ apiAccess: "yes", baaSigned: false }).ok).toBe(false);
    expect(cleanDetails({ vendorName: "x".repeat(81), apiAccess: "unknown", baaSigned: false }).ok).toBe(false);
  });

  it("describes changes in plain words", () => {
    expect(describeChanges(null, { vendorName: "QB", apiAccess: "no", baaSigned: false })).toEqual([
      "Software set to QB", "No connection access; using spreadsheet or fax",
    ]);
    expect(describeChanges({ vendorName: "QB", apiAccess: "no", baaSigned: false }, { vendorName: "QB", apiAccess: "no", baaSigned: false })).toEqual([]);
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "corporate" | "admin" | "billing" | "cna", loc?: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  return {
    a, b,
    corp: await make("corp", "corporate"),
    admin: await make("adm", "admin", a),
    billing: await make("bill", "billing", a),
    cna: await make("cna", "cna", a),
  };
}

describe("integrations access", () => {
  it("billing can view, only leadership can change, and every change is logged", async () => {
    const t = convexTest(schema, modules);
    const { a, b, corp, admin, billing, cna } = await setup(t);
    const details = { vendorName: "QuickBooks", apiAccess: "yes" as const, baaSigned: false };

    expect(await cna.query(api.integrations.overview, {})).toBeNull();
    const seen = await billing.query(api.integrations.overview, {});
    expect(seen!.canManage).toBe(false);
    expect(seen!.systems.every((s) => s.status === "not_set_up")).toBe(true);

    await expect(billing.mutation(api.integrations.save, { system: "billing", details })).rejects.toThrow(/permission/);
    await expect(admin.mutation(api.integrations.save, { locationId: b, system: "billing", details })).rejects.toThrow(/access/);

    await admin.mutation(api.integrations.save, { system: "billing", details });
    await admin.mutation(api.integrations.save, { system: "billing", details }); // no change, no log
    await admin.mutation(api.integrations.setEnabled, { system: "billing", enabled: false });

    const after = await billing.query(api.integrations.overview, {});
    expect(after!.systems.find((s) => s.key === "billing")!.status).toBe("off");
    expect(after!.events).toHaveLength(2);

    // Corporate works in any community; B is untouched
    const other = await corp.query(api.integrations.overview, { locationId: b });
    expect(other!.systems.find((s) => s.key === "billing")!.status).toBe("not_set_up");
    await expect(corp.mutation(api.integrations.setEnabled, { locationId: b, system: "pharmacy", enabled: true })).rejects.toThrow(/software name/);

    const logs = await t.run((ctx) => ctx.db.query("audit_logs").collect());
    expect(logs.filter((l) => l.resourceType === "integration")).toHaveLength(2);
    expect(a).toBeDefined();
  });

  it("clearing the software name turns the connection off", async () => {
    const t = convexTest(schema, modules);
    const { admin } = await setup(t);
    await admin.mutation(api.integrations.save, { system: "vendors", details: { vendorName: "Medline", apiAccess: "unknown", baaSigned: false } });
    await admin.mutation(api.integrations.save, { system: "vendors", details: { apiAccess: "unknown", baaSigned: false } });
    const row = (await admin.query(api.integrations.overview, {}))!.systems.find((s) => s.key === "vendors")!;
    expect(row.state?.enabled).toBe(false);
    expect(row.state?.vendorName).toBeUndefined();
    expect(row.status).toBe("not_set_up");
  });
});
