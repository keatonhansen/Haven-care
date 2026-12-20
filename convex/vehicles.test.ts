import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { inspectionStatus, serviceStatus, trainingState, validateLog } from "./vehiclesLogic";

describe("vehicle rules", () => {
  it("flags weekly inspections", () => {
    expect(inspectionStatus(null, "2026-06-15").level).toBe("overdue");
    expect(inspectionStatus("2026-06-10", "2026-06-15").level).toBe("ok");
    expect(inspectionStatus("2026-06-09", "2026-06-15")).toMatchObject({ level: "soon", text: "Inspection due tomorrow" });
    expect(inspectionStatus("2026-06-08", "2026-06-15")).toMatchObject({ level: "soon", text: "Inspection due today" });
    expect(inspectionStatus("2026-06-06", "2026-06-15")).toMatchObject({ level: "overdue", text: "Inspection overdue by 2 days" });
  });

  it("uses whichever of date or mileage comes due first", () => {
    expect(serviceStatus(null, 1000, "2026-06-15")).toBeNull();
    expect(serviceStatus({ nextDueDate: "2026-09-01" }, null, "2026-06-15")?.level).toBe("ok");
    expect(serviceStatus({ nextDueDate: "2026-06-20" }, null, "2026-06-15")?.level).toBe("soon");
    expect(serviceStatus({ nextDueDate: "2026-09-01", nextDueMiles: 50_000 }, 50_100, "2026-06-15")).toMatchObject({ level: "overdue", text: "Service overdue by 100 miles" });
    expect(serviceStatus({ nextDueMiles: 50_000 }, 49_700, "2026-06-15")?.level).toBe("soon");
  });

  it("validates log entries", () => {
    const today = "2026-06-15";
    expect(validateLog({ kind: "inspection", date: today, passed: true }, today)).toBeNull();
    expect(validateLog({ kind: "inspection", date: today }, today)).toMatch(/passed/);
    expect(validateLog({ kind: "inspection", date: today, passed: false }, today)).toMatch(/problem/);
    expect(validateLog({ kind: "oil", date: "2026-06-20" }, today)).toMatch(/future/);
    expect(validateLog({ kind: "oil", date: today, mileage: 40_000, nextDueMiles: 39_000 }, today)).toMatch(/above/);
    expect(validateLog({ kind: "oil", date: today, nextDueDate: today }, today)).toMatch(/after/);
  });

  it("counts training only when approved and not past renewal", () => {
    expect(trainingState({}, "2026-06-15")).toBe("pending");
    expect(trainingState({ approvedAt: "2026-01-01T00:00:00Z" }, "2026-06-15")).toBe("approved");
    expect(trainingState({ approvedAt: "2026-01-01T00:00:00Z", expires: "2026-06-14" }, "2026-06-15")).toBe("expired");
  });
});

type Role = "maintenance" | "driver" | "admin";

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: Role, loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  return {
    locationId,
    tech: await make("tech", "maintenance", locationId),
    driver: await make("driver", "driver", locationId),
    ed: await make("ed", "admin", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const bus = { name: "Bus 1", wheelchair: true, seats: 12 };

describe("vehicles", () => {
  it("lets maintenance manage vehicles and anyone log inspections", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, driver, outsider } = await setup(t);
    await expect(driver.identity.mutation(api.vehicles.saveVehicle, { locationId, ...bus })).rejects.toThrow(/maintenance staff/);
    await expect(outsider.identity.mutation(api.vehicles.saveVehicle, { locationId, ...bus })).rejects.toThrow(/access/);
    const vehicleId = await tech.identity.mutation(api.vehicles.saveVehicle, { locationId, ...bus });

    await driver.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "inspection", date: daysAgo(2), passed: true, mileage: 41_000 });
    await tech.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "oil", date: daysAgo(10), mileage: 40_500, nextDueMiles: 45_500 });
    await expect(outsider.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "inspection", date: daysAgo(0), passed: true })).rejects.toThrow(/access/);

    const data = await driver.identity.query(api.vehicles.overview, { locationId });
    expect(data?.vehicles[0]).toMatchObject({
      lastInspection: { date: daysAgo(2), passed: true },
      lastService: { kind: "oil" },
      nextDue: { nextDueMiles: 45_500 },
      currentMiles: 41_000,
    });
    expect(data?.canEdit).toBe(false);

    // Retiring keeps the history but hides the vehicle and blocks new entries
    await tech.identity.mutation(api.vehicles.retireVehicle, { id: vehicleId });
    expect((await tech.identity.query(api.vehicles.overview, { locationId }))?.vehicles).toHaveLength(0);
    expect(await tech.identity.query(api.vehicles.vehicleLogs, { vehicleId })).toHaveLength(2);
    await expect(driver.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "inspection", date: daysAgo(0), passed: true })).rejects.toThrow(/not found/);
  });

  it("only lets the logger or maintenance remove an entry", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, driver } = await setup(t);
    const vehicleId = await tech.identity.mutation(api.vehicles.saveVehicle, { locationId, ...bus });
    const techLog = await tech.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "repair", date: daysAgo(0) });
    await expect(driver.identity.mutation(api.vehicles.deleteLog, { id: techLog })).rejects.toThrow(/logged it/);
    const driverLog = await driver.identity.mutation(api.vehicles.logVehicle, { vehicleId, kind: "inspection", date: daysAgo(0), passed: true });
    await driver.identity.mutation(api.vehicles.deleteLog, { id: driverLog });
  });

  it("requires Executive Director approval for driver training", async () => {
    const t = convexTest(schema, modules);
    const { locationId, tech, driver, ed, outsider } = await setup(t);
    await expect(driver.identity.mutation(api.vehicles.logTraining, { locationId, staffId: driver.id, date: daysAgo(1), topic: "Defensive driving" })).rejects.toThrow(/maintenance staff/);
    await expect(tech.identity.mutation(api.vehicles.logTraining, { locationId, staffId: outsider.id, date: daysAgo(1), topic: "Defensive driving" })).rejects.toThrow(/staff member/);
    const id = await tech.identity.mutation(api.vehicles.logTraining, { locationId, staffId: driver.id, date: daysAgo(1), topic: "Defensive driving" });

    await expect(tech.identity.mutation(api.vehicles.approveTraining, { id })).rejects.toThrow(/Executive Director/);
    await ed.identity.mutation(api.vehicles.approveTraining, { id });
    const [row] = (await driver.identity.query(api.vehicles.trainings, { locationId })) ?? [];
    expect(row).toMatchObject({ staffName: "driver", approvedByName: "ed" });

    // A signed record can only be removed by the Executive Director
    await expect(tech.identity.mutation(api.vehicles.deleteTraining, { id })).rejects.toThrow(/Executive Director/);

    // Nobody approves their own training
    const own = await tech.identity.mutation(api.vehicles.logTraining, { locationId, staffId: ed.id, date: daysAgo(1), topic: "Wheelchair lift" });
    await expect(ed.identity.mutation(api.vehicles.approveTraining, { id: own })).rejects.toThrow(/your own/);
    await ed.identity.mutation(api.vehicles.deleteTraining, { id });
  });
});
