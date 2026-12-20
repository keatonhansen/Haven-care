import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";

async function makeUser(
  t: ReturnType<typeof convexTest>,
  subject: string,
  role: "driver" | "nursing" | undefined,
  locationId?: Id<"locations">,
) {
  const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
  await identity.mutation(api.users.updateCurrentUser, {});
  const current = await identity.query(api.users.getCurrentUser, {});
  if (!current) throw new Error("user not created");
  await t.run(async (ctx) => {
    await ctx.db.patch(current._id, { role, ...(locationId ? { locationId } : {}) });
  });
  return { identity, userId: current._id };
}

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const nurse = await makeUser(t, "nurse", "nursing", locationId);
  const driver = await makeUser(t, "driver", "driver", locationId);
  const leadId = await t.run((ctx) =>
    ctx.db.insert("leads", { firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId, createdBy: nurse.userId }),
  );
  return { locationId, nurse, driver, leadId };
}

const BASE = {
  pickupTime: "2026-10-26T15:00:00.000Z",
  destination: "Dr. Patel",
  purpose: "medical" as const,
  escortNeeded: true,
  wheelchairVan: false,
};

describe("rides", () => {
  it("walks a ride through check out, arrived, returned and assigns the driver who checks it out", async () => {
    const t = convexTest(schema, modules);
    const { nurse, driver, leadId } = await setup(t);
    const id = await nurse.identity.mutation(api.rides.create, { leadId, ...BASE });

    expect(await driver.identity.mutation(api.rides.advanceStatus, { id })).toBe("en_route");
    expect(await driver.identity.mutation(api.rides.advanceStatus, { id })).toBe("arrived");
    expect(await driver.identity.mutation(api.rides.advanceStatus, { id })).toBe("returned");
    await expect(driver.identity.mutation(api.rides.advanceStatus, { id })).rejects.toThrow();

    const ride = await t.run((ctx) => ctx.db.get(id));
    expect(ride!.driverId).toBe(driver.userId);
    expect(ride!.checkedOutAt && ride!.arrivedAt && ride!.returnedAt).toBeTruthy();
  });

  it("rejects a return time before pickup", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    await expect(
      nurse.identity.mutation(api.rides.create, { leadId, ...BASE, returnTime: "2026-10-26T14:00:00.000Z" }),
    ).rejects.toThrow();
  });

  it("requests one ride per appointment, picking up 30 minutes early", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const appointmentId = await t.run((ctx) =>
      ctx.db.insert("appointments", {
        leadId, title: "Cardiology", type: "other", location: "St. George Regional",
        startTime: "2026-10-27T17:00:00.000Z", endTime: "2026-10-27T18:00:00.000Z",
        status: "scheduled", createdBy: nurse.userId,
      }),
    );
    const id = await nurse.identity.mutation(api.rides.requestFromAppointment, { appointmentId });
    const ride = await t.run((ctx) => ctx.db.get(id));
    expect(ride!.pickupTime).toBe("2026-10-27T16:30:00.000Z");
    expect(ride!.destination).toBe("St. George Regional");
    await expect(nurse.identity.mutation(api.rides.requestFromAppointment, { appointmentId })).rejects.toThrow();
  });

  it("keeps rides within the community and away from users without a staff role", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    await nurse.identity.mutation(api.rides.create, { leadId, ...BASE });
    const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
    const otherNurse = await makeUser(t, "other", "nursing", otherLocation);
    const family = await makeUser(t, "family", undefined);
    const range = { start: "2026-10-26T00:00:00.000Z", end: "2026-10-27T00:00:00.000Z" };

    expect(await nurse.identity.query(api.rides.listRange, range)).toHaveLength(1);
    expect(await otherNurse.identity.query(api.rides.listRange, range)).toHaveLength(0);
    expect(await family.identity.query(api.rides.listRange, range)).toHaveLength(0);
    await expect(otherNurse.identity.mutation(api.rides.create, { leadId, ...BASE })).rejects.toThrow();
  });

  it("shows families only their resident's upcoming rides", async () => {
    const t = convexTest(schema, modules);
    const { nurse, leadId } = await setup(t);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    await nurse.identity.mutation(api.rides.create, { leadId, ...BASE, pickupTime: future });
    const family = await makeUser(t, "family", undefined);
    const stranger = await makeUser(t, "stranger", undefined);
    await t.run((ctx) =>
      ctx.db.insert("family_access", {
        leadId, inviteEmail: "family@example.com", name: "Sam", accessLevel: "view", active: true, createdBy: nurse.userId,
      }),
    );

    const rides = await family.identity.query(api.familyPortal.familyUpcomingRides, { leadId });
    expect(rides).toHaveLength(1);
    expect(rides[0]).not.toHaveProperty("notes");
    expect(await stranger.identity.query(api.familyPortal.familyUpcomingRides, { leadId })).toHaveLength(0);
  });
});
