import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { draftOfferEmail, longDate, renderOfferEmailHtml } from "./waitlistEmailLogic";

async function setup(opts: { sender?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "St. George", slug: "sg", isActive: true }));
  const ann = t.withIdentity({ subject: "ann", name: "Ann Lee", email: "ann@abbington.com" });
  const cna = t.withIdentity({ subject: "cna", name: "Cara" });
  await ann.mutation(api.users.updateCurrentUser, {});
  await cna.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    for (const u of users) await ctx.db.patch(u._id, { role: u.name === "Ann Lee" ? "admin" : "cna", locationId, phone: "435-555-0100" });
    if (opts.sender !== false) await ctx.db.insert("app_settings", { key: "sender_email", value: "hello@abbington.com" });
    const renee = await ctx.db.insert("leads", {
      firstName: "Renee", lastName: "Norton", stage: "approved", locationId, createdBy: users[0]._id,
      email: "renee@example.com", poaName: "Mark Norton", poaRelationship: "Son", poaEmail: "mark@example.com",
    });
    const apt = await ctx.db.insert("rooms", { roomNumber: "214", roomType: "one_bedroom", wing: "North", status: "available", locationId });
    return { renee, apt };
  });
  const entry = await ann.mutation(api.waitlist.add, { leadId: ids.renee, roomTypes: [], wings: [] });
  return { t, ann, cna, entry, ...ids };
}

describe("waitlist offer email wording", () => {
  it("writes to the prospect directly or about them to family", () => {
    const base = { prospectName: "Renee Norton", roomNumber: "214", roomType: "one_bedroom", wing: "North", holdUntil: "2026-10-30", communityName: "The Abbington St. George", staffName: "Ann Lee", staffPhone: "435-555-0100" };
    const self = draftOfferEmail({ ...base, recipientName: "Renee Norton", toFamily: false });
    expect(self.body).toMatch(/^Hi Renee,/);
    expect(self.body).toContain("Apt 214, a one-bedroom apartment in our North wing");
    expect(self.body).toContain("holding it for you until Friday, October 30");
    expect(self.body).toContain("call me at 435-555-0100");
    const family = draftOfferEmail({ ...base, recipientName: "Mark Norton", toFamily: true });
    expect(family.body).toMatch(/^Hi Mark,/);
    expect(family.body).toContain("what Renee was looking for");
  });

  it("escapes what staff type when turning it into an email", () => {
    const html = renderOfferEmailHtml("Hi <b>Mark</b>,\n\nLine one\nline two", "St. George & Co");
    expect(html).toContain("Hi &lt;b&gt;Mark&lt;/b&gt;,");
    expect(html).toContain("Line one<br>line two");
    expect(html).toContain("St. George &amp; Co");
    expect(longDate("2026-01-05")).toBe("Monday, January 5");
  });
});

describe("sending the offer email", () => {
  it("offers both contacts and only works while an offer is open", async () => {
    const { ann, entry, apt } = await setup();
    await expect(ann.query(api.waitlistEmail.offerEmailDraft, { id: entry })).rejects.toThrow(/no open offer/);
    await ann.mutation(api.waitlist.offer, { id: entry, roomId: apt, holdUntil: "2099-01-01" });
    const draft = (await ann.query(api.waitlistEmail.offerEmailDraft, { id: entry }))!;
    expect(draft.recipients.map((r) => r.key)).toEqual(["prospect", "family"]);
    expect(draft.recipients[1].label).toBe("Mark Norton (Son)");
    expect(draft.recipients[1].draft.body).toMatch(/^Hi Mark,/);
    expect(draft.senderReady).toBe(true);
  });

  it("sends what staff reviewed, records it, and blocks others", async () => {
    const { t, ann, cna, entry, apt, renee } = await setup();
    await ann.mutation(api.waitlist.offer, { id: entry, roomId: apt, holdUntil: "2099-01-01" });
    const args = { id: entry, to: ["family" as const], subject: "Apartment ready", body: "Hi Mark,\n\nCustom note." };
    await expect(cna.mutation(api.waitlistEmail.sendOfferEmail, args)).rejects.toThrow();
    await expect(ann.mutation(api.waitlistEmail.sendOfferEmail, { ...args, body: "  " })).rejects.toThrow(/empty/);
    expect(await ann.mutation(api.waitlistEmail.sendOfferEmail, args)).toBe(1);

    const state = await t.run(async (ctx) => ({
      entry: await ctx.db.get(entry),
      activity: (await ctx.db.query("activities").collect()).find((a) => a.leadId === renee && a.type === "email"),
      jobs: await ctx.db.system.query("_scheduled_functions").collect(),
    }));
    expect(state.entry?.offerEmailTo).toBe("Mark Norton");
    expect(state.activity?.content).toContain("Custom note.");
    const job = state.jobs.find((j) => j.name.includes("sendWaitlistOffer"));
    expect(job?.args[0]).toMatchObject({ to: "mark@example.com", from: "hello@abbington.com", replyTo: "ann@abbington.com", body: "Hi Mark,\n\nCustom note." });

    // Declining clears the "emailed" mark so the next offer starts fresh
    await ann.mutation(api.waitlist.declineOffer, { id: entry });
    expect((await t.run((ctx) => ctx.db.get(entry)))?.offerEmailSentAt).toBeUndefined();
  });

  it("won't send without a sender email set up", async () => {
    const { ann, entry, apt } = await setup({ sender: false });
    await ann.mutation(api.waitlist.offer, { id: entry, roomId: apt, holdUntil: "2099-01-01" });
    await expect(ann.mutation(api.waitlistEmail.sendOfferEmail, { id: entry, to: ["prospect"], subject: "Hi", body: "Hello" })).rejects.toThrow(/sender email/);
  });
});
