import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { T0, newResident, rejects, setup, signIn } from "./helpers";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); });
afterEach(() => vi.useRealTimers());

const auditFor = (t: any, residentId: string, action: string) =>
  t.run((ctx: any) => ctx.db.query("audit").filter((q: any) => q.and(q.eq(q.field("residentId"), residentId), q.eq(q.field("action"), action))).collect());

describe("resident records", () => {
  test("NKDA is a flag, never counted as an allergy", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const id = await as.mutation(api.residents.create, { sessionId, data: newResident({ nkda: false, allergies: ["NKDA"] }) });
    const r = await t.run((ctx: any) => ctx.db.get(id));
    expect(r.nkda).toBe(true);
    expect(r.allergies).toEqual([]);
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ nkda: true, allergies: ["Sulfa"] }) }), "INVALID");
  });

  test("validation: names, room, real past DOB, SSN format", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ firstName: "  " }) }), "INVALID");
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ room: "" }) }), "INVALID");
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ dateOfBirth: "2030-01-01" }) }), "INVALID");
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ dateOfBirth: "1940-13-40" }) }), "INVALID");
    await rejects(as.mutation(api.residents.create, { sessionId, data: newResident({ ssn: "123456789" }) }), "INVALID");
  });

  test("caregivers and med techs can't edit records", async () => {
    const { t, ids } = await setup();
    for (const who of [ids.caregiver, ids.medtech]) {
      const { as, sessionId } = await signIn(t, who);
      await rejects(as.mutation(api.residents.create, { sessionId, data: newResident() }), "FORBIDDEN");
    }
  });

  test("an edit is audited with old and new values; SSN only as last 4", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const { changed } = await as.mutation(api.residents.update, {
      sessionId, residentId: ids.resident,
      data: { ...newResident({ firstName: "Fake", lastName: "Resident", room: "102", nkda: false, allergies: ["Penicillin"] }), dateOfBirth: undefined, diagnoses: undefined, ssn: "000-00-9876" },
    });
    expect(changed).toBe(2);
    const [row] = await auditFor(t, ids.resident, "edit");
    expect(row.detail).toContain('room: "101" -> "102"');
    expect(row.detail).toContain("1234");
    expect(row.detail).toContain("9876");
    expect(row.detail).not.toContain("000-00");
  });

  test("leaving masked fields out of an edit keeps them; an empty SSN clears it", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const base = { ...newResident({ firstName: "Fake", lastName: "Resident", room: "101", nkda: false, allergies: ["Penicillin"] }), dateOfBirth: undefined, diagnoses: undefined };
    await as.mutation(api.residents.update, { sessionId, residentId: ids.resident, data: { ...base, physician: "Dr. Fake" } });
    let r = await t.run((ctx: any) => ctx.db.get(ids.resident));
    expect(r.ssn).toBe("000-00-1234");
    expect(r.dateOfBirth).toBe("1938-04-02");
    expect(r.diagnoses).toEqual(["Fake diagnosis A", "Fake diagnosis B"]);
    await as.mutation(api.residents.update, { sessionId, residentId: ids.resident, data: { ...base, physician: "Dr. Fake", ssn: "" } });
    r = await t.run((ctx: any) => ctx.db.get(ids.resident));
    expect(r.ssn).toBeUndefined();
  });

  test("a nurse can't edit a resident in another community", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    await rejects(as.mutation(api.residents.update, { sessionId, residentId: ids.residentOther, data: { ...newResident(), dateOfBirth: undefined, diagnoses: undefined } }), "FORBIDDEN");
  });
});
