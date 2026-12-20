import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function makeUser(
  t: ReturnType<typeof convexTest>,
  subject: string,
  role: "corporate" | "sales",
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
    // Security milestone: resident reads need an active, MFA-verified session
    const now = Date.now();
    await ctx.db.insert("staff_sessions", { userId: current._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
  });
  return identity;
}

async function setupLocationsAndUsers(t: ReturnType<typeof convexTest>) {
  const locationAId = await t.run(async (ctx) =>
    ctx.db.insert("locations", { name: "Location A", slug: "location_a", isActive: true }),
  );
  const locationBId = await t.run(async (ctx) =>
    ctx.db.insert("locations", { name: "Location B", slug: "location_b", isActive: true }),
  );

  const corporateUser = await makeUser(t, "corporate-1", "corporate");
  const staffAUser = await makeUser(t, "staff-a", "sales", locationAId);
  const staffBUser = await makeUser(t, "staff-b", "sales", locationBId);

  return { locationAId, locationBId, corporateUser, staffAUser, staffBUser };
}

describe("leads location scoping", () => {
  it("scopes list() to the caller's assigned location", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, staffAUser, staffBUser } = await setupLocationsAndUsers(t);

    await staffAUser.mutation(api.leads.create, {
      firstName: "Alice",
      lastName: "Anderson",
      stage: "inquiry",
    });
    await staffBUser.mutation(api.leads.create, {
      firstName: "Bob",
      lastName: "Baker",
      stage: "inquiry",
    });

    const aResults = await staffAUser.query(api.leads.list, {});
    expect(aResults).toHaveLength(1);
    expect(aResults[0]?.firstName).toBe("Alice");
    expect(aResults[0]?.locationId).toBe(locationAId);

    const bResults = await staffBUser.query(api.leads.list, {});
    expect(bResults).toHaveLength(1);
    expect(bResults[0]?.firstName).toBe("Bob");
  });

  it("lets corporate see every location, and filter down to one", async () => {
    const t = convexTest(schema, modules);
    const { locationAId, locationBId, corporateUser, staffAUser, staffBUser } = await setupLocationsAndUsers(t);

    await staffAUser.mutation(api.leads.create, { firstName: "Alice", lastName: "Anderson", stage: "inquiry" });
    await staffBUser.mutation(api.leads.create, { firstName: "Bob", lastName: "Baker", stage: "inquiry" });

    const allResults = await corporateUser.query(api.leads.list, {});
    expect(allResults).toHaveLength(2);

    const filteredToA = await corporateUser.query(api.leads.list, { locationId: locationAId });
    expect(filteredToA).toHaveLength(1);
    expect(filteredToA[0]?.firstName).toBe("Alice");

    const filteredToB = await corporateUser.query(api.leads.list, { locationId: locationBId });
    expect(filteredToB).toHaveLength(1);
    expect(filteredToB[0]?.firstName).toBe("Bob");
  });

  it("blocks a staff member from reading or editing another location's lead", async () => {
    const t = convexTest(schema, modules);
    const { staffAUser, staffBUser } = await setupLocationsAndUsers(t);

    const leadId = await staffAUser.mutation(api.leads.create, {
      firstName: "Alice",
      lastName: "Anderson",
      stage: "inquiry",
    });

    // get() returns null instead of leaking the other location's resident
    const asB = await staffBUser.query(api.leads.get, { id: leadId });
    expect(asB).toBeNull();

    // update() throws rather than silently succeeding
    await expect(
      staffBUser.mutation(api.leads.update, { id: leadId, notes: "hacked" }),
    ).rejects.toThrow();

    // the resident's own location staff can still read and edit it
    const asA = await staffAUser.query(api.leads.get, { id: leadId });
    expect(asA?.firstName).toBe("Alice");
  });

  it("requires a location to create a lead", async () => {
    const t = convexTest(schema, modules);
    const corporateUser = await makeUser(t, "corp-no-loc", "corporate");

    // Corporate with no locationId argument supplied cannot create a lead
    await expect(
      corporateUser.mutation(api.leads.create, { firstName: "X", lastName: "Y", stage: "inquiry" }),
    ).rejects.toThrow();
  });
});

describe("locations.seedAndBackfill", () => {
  it("backfills existing users and leads to the default location", async () => {
    const t = convexTest(schema, modules);
    const corporateUser = await makeUser(t, "corp", "corporate");

    // A legacy user/lead created before locations existed, with no locationId
    const legacyUserId = await t.run(async (ctx) =>
      ctx.db.insert("users", { tokenIdentifier: "legacy|1", role: "sales" }),
    );
    const legacyLeadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        firstName: "Legacy",
        lastName: "Resident",
        stage: "moved_in",
        createdBy: legacyUserId,
      }),
    );

    const result = await corporateUser.mutation(api.locations.seedAndBackfill, {});
    expect(result.created).toBe(6);
    expect(result.backfilledUsers).toBeGreaterThanOrEqual(1);
    expect(result.backfilledLeads).toBeGreaterThanOrEqual(1);

    const backfilledUser = await t.run(async (ctx) => ctx.db.get(legacyUserId));
    const backfilledLead = await t.run(async (ctx) => ctx.db.get(legacyLeadId));
    expect(backfilledUser?.locationId).toBeDefined();
    expect(backfilledLead?.locationId).toBeDefined();

    const defaultLocation = await t.run(async (ctx) => ctx.db.get(backfilledLead!.locationId!));
    expect(defaultLocation?.slug).toBe("st_george");
  });
});
