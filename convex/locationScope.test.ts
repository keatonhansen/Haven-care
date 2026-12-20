import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel.d.ts";

async function makeUser(
  t: ReturnType<typeof convexTest>,
  subject: string,
  role: "corporate" | "nursing" | "admin",
  locationId?: string,
) {
  const identity = t.withIdentity({ subject, name: subject });
  await identity.mutation(api.users.updateCurrentUser, {});
  const current = await identity.query(api.users.getCurrentUser, {});
  if (!current) throw new Error("user not created");
  await t.run(async (ctx) => {
    await ctx.db.patch(current._id, {
      role,
      ...(locationId ? { locationId: locationId as never } : {}),
    });
  });
  return identity;
}

async function setupLocations(t: ReturnType<typeof convexTest>) {
  const locationAId = await t.run(async (ctx) =>
    ctx.db.insert("locations", { name: "Location A", slug: "location_a", isActive: true }),
  );
  const locationBId = await t.run(async (ctx) =>
    ctx.db.insert("locations", { name: "Location B", slug: "location_b", isActive: true }),
  );
  return { locationAId, locationBId };
}

describe("incidents location scoping", () => {
  it("scopes facility-wide incidents to the caller's location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId } = await setupLocations(t);
    const nurseA = await makeUser(t, "nurse-a", "nursing", locationAId);
    const nurseB = await makeUser(t, "nurse-b", "nursing", locationBId);

    await nurseA.mutation(api.incidents.create, {
      incidentType: "fall",
      severity: "low",
      status: "open",
      incidentDate: "2026-01-01",
      description: "Facility-wide incident at location A",
    });
    await nurseB.mutation(api.incidents.create, {
      incidentType: "injury",
      severity: "moderate",
      status: "open",
      incidentDate: "2026-01-02",
      description: "Facility-wide incident at location B",
    });

    const aResults = await nurseA.query(api.incidents.list, {});
    expect(aResults).toHaveLength(1);
    expect(aResults[0]?.description).toBe("Facility-wide incident at location A");

    const bResults = await nurseB.query(api.incidents.list, {});
    expect(bResults).toHaveLength(1);
    expect(bResults[0]?.description).toBe("Facility-wide incident at location B");
  });

  it("lets corporate see and filter across every location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId } = await setupLocations(t);
    const nurseA = await makeUser(t, "nurse-a2", "nursing", locationAId);
    const corporate = await makeUser(t, "corp-inc", "corporate");

    await nurseA.mutation(api.incidents.create, {
      incidentType: "fall",
      severity: "low",
      status: "open",
      incidentDate: "2026-01-01",
      description: "Location A incident",
    });
    await corporate.mutation(api.incidents.create, {
      locationId: locationBId as never,
      incidentType: "injury",
      severity: "high",
      status: "open",
      incidentDate: "2026-01-03",
      description: "Location B incident logged by corporate",
    });

    const allResults = await corporate.query(api.incidents.list, {});
    expect(allResults).toHaveLength(2);

    const filteredToB = await corporate.query(api.incidents.list, { locationId: locationBId });
    expect(filteredToB).toHaveLength(1);
    expect(filteredToB[0]?.description).toBe("Location B incident logged by corporate");
  });

  it("blocks updating an incident from another location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId } = await setupLocations(t);
    const nurseA = await makeUser(t, "nurse-a3", "nursing", locationAId);
    const nurseB = await makeUser(t, "nurse-b3", "nursing", locationBId);

    const incidentId = await nurseA.mutation(api.incidents.create, {
      incidentType: "fall",
      severity: "low",
      status: "open",
      incidentDate: "2026-01-01",
      description: "Location A incident",
    });

    await expect(
      nurseB.mutation(api.incidents.updateStatus, { id: incidentId, status: "closed" }),
    ).rejects.toThrow();
  });
});

describe("work orders location scoping", () => {
  it("scopes facility-wide work orders to the caller's location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId } = await setupLocations(t);
    const adminA = await makeUser(t, "admin-a", "admin", locationAId);
    const adminB = await makeUser(t, "admin-b", "admin", locationBId);

    await adminA.mutation(api.workOrders.create, {
      orderType: "general",
      priority: "normal",
      description: "Fix sink at location A",
      sendEmail: false,
    });
    await adminB.mutation(api.workOrders.create, {
      orderType: "electrical",
      priority: "urgent",
      description: "Fix outlet at location B",
      sendEmail: false,
    });

    const aResults = await adminA.query(api.workOrders.list, { limit: 20 });
    expect(aResults).toHaveLength(1);
    expect(aResults[0]?.description).toBe("Fix sink at location A");

    const bResults = await adminB.query(api.workOrders.list, { limit: 20 });
    expect(bResults).toHaveLength(1);
    expect(bResults[0]?.description).toBe("Fix outlet at location B");
  });

  it("blocks assigning a work order from another location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId } = await setupLocations(t);
    const adminA = await makeUser(t, "admin-a2", "admin", locationAId);
    const adminB = await makeUser(t, "admin-b2", "admin", locationBId);

    const orderId = await adminA.mutation(api.workOrders.create, {
      orderType: "general",
      priority: "normal",
      description: "Location A order",
      sendEmail: false,
    });

    await expect(
      adminB.mutation(api.workOrders.assign, { id: orderId as Id<"work_orders">, assignedTo: undefined }),
    ).rejects.toThrow();
  });
});
