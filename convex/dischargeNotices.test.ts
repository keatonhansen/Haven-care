import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

async function setup(role: "admin" | "front_desk" = "admin") {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const staff = t.withIdentity({ subject: "staff", name: "Ann Admin" });
  await staff.mutation(api.users.updateCurrentUser, {});
  const leadId = await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").first())!;
    await ctx.db.patch(user._id, { role, locationId });
    return ctx.db.insert("leads", { firstName: "Lorraine", lastName: "Carlson", stage: "moved_in", locationId, createdBy: user._id });
  });
  return { t, staff, leadId };
}

const notice = {
  reason: "needs_not_met" as const, reasonDetails: "Needs skilled nursing", noticeDate: "2026-10-01", effectiveDate: "2026-11-01",
  deliveryMethod: "hand" as const, deliveredTo: "Lorraine Carlson", ombudsmanContact: "Utah LTC Ombudsman 801-538-3910",
};

describe("discharge notices", () => {
  it("records a notice, blocks a second active one, and requires transition prep to complete", async () => {
    const { staff, leadId } = await setup();
    const id = await staff.mutation(api.dischargeNotices.create, { leadId, ...notice });
    await expect(staff.mutation(api.dischargeNotices.create, { leadId, ...notice })).rejects.toThrow(/already has an active notice/);
    await expect(staff.mutation(api.dischargeNotices.setStatus, { id, status: "completed" })).rejects.toThrow(/transition preparation/);
    await staff.mutation(api.dischargeNotices.recordOmbudsmanCopy, { id, method: "email" });
    await staff.mutation(api.dischargeNotices.recordTransition, { id, notes: "Sent care plan" });
    await staff.mutation(api.dischargeNotices.setStatus, { id, status: "completed" });
    const data = await staff.query(api.dischargeNotices.listForLead, { leadId });
    expect(data?.notices[0]).toMatchObject({ status: "completed", ombudsmanMethod: "email", daysNotice: 31, ombudsmanLate: false });
  });

  it("enforces the 30-day rule and the role check", async () => {
    const admin = await setup();
    await expect(admin.staff.mutation(api.dischargeNotices.create, { leadId: admin.leadId, ...notice, effectiveDate: "2026-10-10" })).rejects.toThrow(/at least 30 days/);
    const desk = await setup("front_desk");
    await expect(desk.staff.mutation(api.dischargeNotices.create, { leadId: desk.leadId, ...notice })).rejects.toThrow(/leadership and nursing/);
  });

  it("does not allow a conference to be held before it was requested", async () => {
    const { staff, leadId } = await setup();
    const id = await staff.mutation(api.dischargeNotices.create, { leadId, ...notice });
    await expect(staff.mutation(api.dischargeNotices.recordConference, { id, heldDate: "2026-10-04" })).rejects.toThrow(/requested first/);
    await staff.mutation(api.dischargeNotices.recordConference, { id, requestedDate: "2026-10-03" });
    await staff.mutation(api.dischargeNotices.recordConference, { id, heldDate: "2026-10-05", notes: "Family agreed" });
    const data = await staff.query(api.dischargeNotices.listForLead, { leadId });
    expect(data?.notices[0]).toMatchObject({ conferenceRequestedDate: "2026-10-03", conferenceHeldDate: "2026-10-05" });
  });
});
