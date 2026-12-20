import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import {
  mapScheduleRecord, mapVisitType, matchResident, missingScheduleColumns, parseDateParts, parseMinutes, parseTimeParts,
} from "./providerLinkLogic";

describe("provider schedule logic", () => {
  it("reads US and ISO dates and rejects impossible ones", () => {
    expect(parseDateParts("12/20/2026")).toEqual({ year: 2026, month: 12, day: 20 });
    expect(parseDateParts("1/5/27")).toEqual({ year: 2027, month: 1, day: 5 });
    expect(parseDateParts("2026-12-20 09:30")).toEqual({ year: 2026, month: 12, day: 20 });
    expect(parseDateParts("2/30/2026")).toBeNull();
    expect(parseDateParts("next tuesday")).toBeNull();
  });

  it("reads 12 and 24 hour times", () => {
    expect(parseTimeParts("9:30 AM")).toEqual({ hour: 9, minute: 30 });
    expect(parseTimeParts("12:15 pm")).toEqual({ hour: 12, minute: 15 });
    expect(parseTimeParts("12am")).toEqual({ hour: 0, minute: 0 });
    expect(parseTimeParts("1430")).toEqual({ hour: 14, minute: 30 });
    expect(parseTimeParts("13:00 PM")).toBeNull();
    expect(parseTimeParts("9:75")).toBeNull();
  });

  it("falls back to an hour for unreadable durations", () => {
    expect(parseMinutes("30")).toBe(30);
    expect(parseMinutes("45 min")).toBe(45);
    expect(parseMinutes("1:30")).toBe(90);
    expect(parseMinutes("")).toBe(60);
    expect(parseMinutes("0")).toBe(60);
  });

  it("maps provider visit types and columns", () => {
    expect(mapVisitType("Cardiology follow-up")).toBe("specialist");
    expect(mapVisitType("Dental cleaning")).toBe("dental");
    expect(mapVisitType("Ophthalmology")).toBe("vision");
    expect(mapVisitType("Office visit")).toBe("doctor");
    expect(missingScheduleColumns(["patient name", "appointment date"])).toEqual([]);
    expect(missingScheduleColumns(["time", "provider"])).toEqual(["Date", "Patient ID or Patient name"]);
    expect(mapScheduleRecord({ "first name": "Jane", "last name": "Doe", date: "1/2/2027", doctor: "Dr. Ray" }, 2))
      .toMatchObject({ record: 2, name: "Jane Doe", date: "1/2/2027", providerName: "Dr. Ray" });
  });

  it("matches by patient ID first, then by name", () => {
    const residents = [{ leadId: "a", name: "Jane Doe", patientId: "C-1" }, { leadId: "b", name: "Bo Lee", patientId: "" }];
    expect(matchResident({ patientId: "c-1", name: "Someone Else" }, residents)?.leadId).toBe("a");
    expect(matchResident({ patientId: "", name: "Lee, Bo" }, residents)?.leadId).toBe("b");
    expect(matchResident({ patientId: "X", name: "Nobody" }, residents)).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const a = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "a", isActive: true }));
  const b = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "nursing" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return { identity, id: me!._id };
  };
  const nurse = await make("nurse", "nursing", a);
  const cna = await make("cna", "cna", a);
  const lead = await t.run((ctx) => ctx.db.insert("leads", {
    firstName: "Jane", lastName: "Doe", stage: "moved_in", locationId: a, dateOfBirth: "1940-02-03",
    allergies: "Penicillin", advanceDirective: "dnr", createdBy: nurse.id,
  }));
  const otherLead = await t.run((ctx) => ctx.db.insert("leads", { firstName: "X", lastName: "Y", stage: "moved_in", locationId: b, createdBy: nurse.id }));
  await t.run((ctx) => ctx.db.insert("medications", { leadId: lead, name: "Lisinopril", dose: "10 mg", route: "oral", frequency: "Daily", type: "scheduled", timeWindows: ["morning"], isActive: true }));
  return { a, b, nurse: nurse.identity, cna: cna.identity, nurseId: nurse.id, lead, otherLead };
}

const future = (days: number, hour = 10) => {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const row = (record: number, name: string, start?: string, patientId = "") => ({
  record, patientId, name, providerName: "Dr. Ray", type: "doctor" as const, reason: "", location: "",
  startTime: start, endTime: start ? new Date(Date.parse(start) + 3_600_000).toISOString() : undefined,
});

describe("provider connection", () => {
  it("exports a resident summary scoped to the community, and logs it", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, b, lead, otherLead } = await setup(t);

    expect(await cna.query(api.providerLink.setup, {})).toBeNull();
    await expect(cna.mutation(api.providerLink.exportSummary, {})).rejects.toThrow(/provider connection/);
    await expect(nurse.mutation(api.providerLink.exportSummary, { locationId: b })).rejects.toThrow(/access|isn't in your community/);
    await expect(nurse.mutation(api.providerLink.setPatientId, { leadId: otherLead, externalId: "Z" })).rejects.toThrow(/not found|isn't in your community/);

    const before = await nurse.mutation(api.providerLink.exportSummary, {});
    expect(before.missingIds).toBe(1);
    await nurse.mutation(api.providerLink.setPatientId, { leadId: lead, externalId: "CH-7" });
    // A list that names another community's resident is refused outright
    await expect(nurse.mutation(api.providerLink.exportSummary, { leadIds: [lead, otherLead] })).rejects.toThrow(/isn't in your community/);
    const res = await nurse.mutation(api.providerLink.exportSummary, { leadIds: [lead] });
    expect(res.count).toBe(1);
    expect(res.missingIds).toBe(0);
    expect(res.rows[0]).toMatchObject({
      "Provider Patient ID": "CH-7", Resident: "Jane Doe", "Code Status": "DNR", Allergies: "Penicillin", "Active Medications": "Lisinopril 10 mg Daily",
    });

    const events = await t.run((ctx) => ctx.db.query("integration_events").collect());
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.system === "providers")).toBe(true);
  });

  it("previews then imports a schedule, skipping duplicates, past and unmatched rows", async () => {
    const t = convexTest(schema, modules);
    const { nurse, cna, lead, nurseId, a } = await setup(t);
    const booked = future(3);
    await t.run((ctx) => ctx.db.insert("appointments", {
      leadId: lead, locationId: a, title: "Doctor visit", type: "doctor", startTime: booked, endTime: future(3, 11), status: "scheduled", createdBy: nurseId,
    }));
    await nurse.mutation(api.providerLink.setPatientId, { leadId: lead, externalId: "CH-7" });
    const rows = [
      row(1, "", future(5), "ch-7"),                    // new, matched by ID
      row(2, "Doe, Jane", booked),                      // already booked
      row(3, "Jane Doe", future(5)),                    // same time twice in the file
      row(4, "Jane Doe", new Date(Date.now() - 86_400_000).toISOString()),
      row(5, "X Y", future(6)),                         // other community: no match
      { ...row(6, "Jane Doe"), problem: "Can't read the date" },
    ];

    await expect(cna.mutation(api.providerLink.importSchedule, { rows, commit: false })).rejects.toThrow();
    await expect(nurse.mutation(api.providerLink.importSchedule, { rows: [], commit: false })).rejects.toThrow(/no appointment/);

    const preview = await nurse.mutation(api.providerLink.importSchedule, { rows, commit: false });
    expect(preview.counts).toEqual({ new: 1, duplicate: 2, unmatched: 1, past: 1, invalid: 1 });
    expect(preview.created).toBe(0);
    expect(await t.run((ctx) => ctx.db.query("appointments").collect())).toHaveLength(1);

    const done = await nurse.mutation(api.providerLink.importSchedule, { rows, commit: true });
    expect(done.created).toBe(1);
    const appts = await t.run((ctx) => ctx.db.query("appointments").collect());
    expect(appts).toHaveLength(2);
    expect(appts.find((x) => x.startTime === future(5))).toMatchObject({ type: "doctor", providerName: "Dr. Ray", status: "scheduled" });

    // Importing the same file again adds nothing
    expect((await nurse.mutation(api.providerLink.importSchedule, { rows, commit: true })).created).toBe(0);
  });
});
