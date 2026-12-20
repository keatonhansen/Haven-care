import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { MIN, T0, advance, rejects, setup, signIn } from "./helpers";

// T0 is 08:00 on 2026-12-15 in the community's time zone (America/Denver).
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); });
afterEach(() => vi.useRealTimers());

const DAY = "2026-12-15";
const order = (over: Record<string, unknown> = {}) => ({
  drug: "Lisinopril", strength: "10 mg", dose: "1 tab", route: "PO", prn: false, times: ["08:00"],
  startDate: "2026-12-14", prescriber: "Dr. Fake", controlled: false, ...over,
});

async function nurseWithOrder(over: Record<string, unknown> = {}) {
  const s = await setup();
  const nurse = await signIn(s.t, s.ids.nurse);
  const orderId = await nurse.as.mutation(api.meds.createOrder, { sessionId: nurse.sessionId, residentId: s.ids.resident, order: order(over) });
  return { ...s, nurse, orderId };
}
/** Let time pass while the screen stays in use (the app sends a heartbeat every few minutes). */
async function pass(u: { as: any; sessionId: any }, ms: number) {
  while (ms > 0) { const step = Math.min(ms, 5 * MIN); advance(step); ms -= step; await u.as.mutation(api.sessions.heartbeat, { sessionId: u.sessionId }); }
}
const auditRows = (t: any, action: string) =>
  t.run((ctx: any) => ctx.db.query("audit").filter((q: any) => q.eq(q.field("action"), action)).collect());

describe("orders and allergy checks", () => {
  test("an order matching an allergy is blocked until a nurse overrides with a reason", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const pen = order({ drug: "Penicillin VK" });
    await rejects(as.mutation(api.meds.createOrder, { sessionId, residentId: ids.resident, order: pen }), "ALLERGY");
    await rejects(as.mutation(api.meds.createOrder, { sessionId, residentId: ids.resident, order: pen, allergyOverrideReason: "ok" }), "INVALID");
    await as.mutation(api.meds.createOrder, { sessionId, residentId: ids.resident, order: pen, allergyOverrideReason: "Prescriber confirmed tolerance" });
    const [row] = await auditRows(t, "allergy_override");
    expect(row.flagged).toBe(true);
    expect(row.detail).toContain("Prescriber confirmed tolerance");
  });

  test("a med tech can't override an allergy, even with order permission granted", async () => {
    const { t, ids } = await setup();
    await t.run((ctx: any) => ctx.db.insert("permissionOverrides", { userId: ids.medtech, capability: "orders.manage", granted: true, setBy: ids.admin, setAt: Date.now() }));
    const { as, sessionId } = await signIn(t, ids.medtech);
    await rejects(as.mutation(api.meds.createOrder, {
      sessionId, residentId: ids.resident, order: order({ drug: "Penicillin VK" }), allergyOverrideReason: "I checked with the doctor",
    }), "FORBIDDEN");
  });

  test("order validation: times, PRN indication, dates", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.nurse);
    const bad = [order({ times: ["8am"] }), order({ times: [] }), order({ prn: true, times: [] }), order({ stopDate: "2026-12-01" })];
    for (const o of bad) await rejects(as.mutation(api.meds.createOrder, { sessionId, residentId: ids.resident, order: o }), "INVALID");
  });

  test("caregivers can't use the eMAR", async () => {
    const { t, ids } = await setup();
    const { as, sessionId } = await signIn(t, ids.caregiver);
    await rejects(as.query(api.meds.medPass, { sessionId, date: DAY, shift: "day" }), "FORBIDDEN");
  });
});

describe("med pass", () => {
  test("due, late and missed are worked out on the server clock", async () => {
    const { nurse } = await nurseWithOrder({ times: ["06:00", "07:30", "08:00", "09:30"] });
    const statuses = async () => {
      const p = await nurse.as.query(api.meds.medPass, { sessionId: nurse.sessionId, date: DAY, shift: "day" });
      return Object.fromEntries(p.rows[0].doses.map((d: any) => [d.time, [d.status, d.canRecordNow]]));
    };
    expect(await statuses()).toEqual({ "06:00": ["late", true], "07:30": ["due", true], "08:00": ["due", true], "09:30": ["due", false] });
    await pass(nurse, 2.5 * 60 * MIN); // 10:30
    expect(await statuses()).toMatchObject({ "06:00": ["missed", true], "07:30": ["late", true] });
  });

  test("record a dose once; early, off-schedule, refused-without-reason and stopped orders are refused", async () => {
    const { nurse, orderId } = await nurseWithOrder({ times: ["08:00", "09:30"] });
    const { as, sessionId } = nurse;
    await as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 08:00`, status: "given" });
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 08:00`, status: "given" }), "ALREADY_RECORDED");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 09:30`, status: "given" }), "TOO_EARLY");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 08:15`, status: "given" }), "INVALID");
    await pass(nurse, 60 * MIN);
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 09:30`, status: "refused" }), "INVALID");
    await as.mutation(api.meds.stopOrder, { sessionId, orderId });
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 09:30`, status: "refused", reason: "Asleep" }), "ORDER_STOPPED");
  });

  test("a controlled substance needs a second staff member's PIN", async () => {
    const { t, ids, nurse, orderId } = await nurseWithOrder({ drug: "Oxycodone", strength: "5 mg", controlled: true });
    await signIn(t, ids.medtech2, "4680");
    await signIn(t, ids.caregiver, "1357");
    const { as, sessionId } = nurse;
    const slot = `${DAY} 08:00`;
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given" }), "WITNESS_REQUIRED");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given", witnessUserId: ids.nurse, witnessPin: "2580" }), "WITNESS_INVALID");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given", witnessUserId: ids.caregiver, witnessPin: "1357" }), "WITNESS_INVALID");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given", witnessUserId: ids.otherNurse, witnessPin: "2580" }), "WITNESS_INVALID");
    await rejects(as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given", witnessUserId: ids.medtech2, witnessPin: "0000" }), "WITNESS_PIN");
    await as.mutation(api.meds.recordDose, { sessionId, orderId, slot, status: "given", witnessUserId: ids.medtech2, witnessPin: "4680" });
    const [row] = await auditRows(t, "med_admin");
    expect(row.detail).toContain("witness Mia MedTech");
  });

  test("PRN needs a reason; a follow-up not done in 60 minutes shows overdue and is flagged late", async () => {
    const { t, nurse, orderId } = await nurseWithOrder({ drug: "Acetaminophen", strength: "500 mg", prn: true, times: [], prnIndication: "Pain" });
    const { as, sessionId } = nurse;
    await rejects(as.mutation(api.meds.recordPrn, { sessionId, orderId, prnReason: " " }), "INVALID");
    const { adminId } = await as.mutation(api.meds.recordPrn, { sessionId, orderId, prnReason: "Knee pain 6/10" });
    await pass(nurse, 61 * MIN);
    const p = await as.query(api.meds.medPass, { sessionId, date: DAY, shift: "day" });
    expect(p.totals.followUpsOverdue).toBe(1);
    await as.mutation(api.meds.recordPrnFollowUp, { sessionId, adminId, note: "Pain 2/10" });
    const [row] = await auditRows(t, "prn_follow_up");
    expect(row.flagged).toBe(true);
  });
});

describe("monthly MAR", () => {
  test("shows initials, R, M and DC, and needs the record opened first", async () => {
    const { nurse, orderId, ids } = await nurseWithOrder({ times: ["08:00"], startDate: "2026-12-13" });
    const { as, sessionId } = nurse;
    const args = { sessionId, residentId: ids.resident, month: "2026-12" };
    await rejects(as.query(api.meds.monthlyMar, args), "NOT_OPENED");
    await as.mutation(api.residents.open, { sessionId, residentId: ids.resident });
    await as.mutation(api.meds.recordDose, { sessionId, orderId, slot: "2026-12-14 08:00", status: "refused", reason: "Asleep" });
    await as.mutation(api.meds.recordDose, { sessionId, orderId, slot: `${DAY} 08:00`, status: "given" });
    await as.mutation(api.meds.stopOrder, { sessionId, orderId });
    const mar = await as.query(api.meds.monthlyMar, args);
    expect(mar.lines[0].cells).toMatchObject({ "12": "", "13": "M", "14": "R", "15": "NN" });
    expect(mar.lines[0].cells["16"]).toBe("");
  });
});
