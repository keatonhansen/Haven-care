import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel.d.ts";
import schema from "./schema";
import { modules } from "./test.setup";
import { recordFamilyMessage } from "./familyThreads.ts";
import { staleFamilyThreadCount } from "./unreadCounts.ts";

const pause = () => new Promise((r) => setTimeout(r, 5));

async function setup() {
  const t = convexTest(schema, modules);
  const amy = t.withIdentity({ subject: "amy", name: "Amy" });
  const ben = t.withIdentity({ subject: "ben", name: "Ben" });
  const cal = t.withIdentity({ subject: "cal", name: "Cal" });
  for (const u of [amy, ben, cal]) await u.mutation(api.users.updateCurrentUser, {});
  const ids = await t.run(async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const id = (name: string) => users.find((u) => u.name === name)!._id;
    const locationId = await ctx.db.insert("locations", { name: "Abbington", slug: "abbington", isActive: true });
    for (const u of users) await ctx.db.patch(u._id, { role: "admin", locationId });
    const leadId = await ctx.db.insert("leads", { firstName: "Ann", lastName: "Lee", stage: "moved_in", createdBy: id("Amy"), locationId });
    return { amyId: id("Amy"), benId: id("Ben"), calId: id("Cal"), leadId };
  });
  return { t, amy, ben, cal, ...ids };
}

async function familyWrites(t: Awaited<ReturnType<typeof setup>>["t"], leadId: Id<"leads">, body: string) {
  await t.run(async (ctx) => {
    const id = await ctx.db.insert("family_messages", { leadId, senderType: "family", senderName: "Daughter", body });
    await recordFamilyMessage(ctx, (await ctx.db.get(id))!);
  });
}

describe("staff messaging", () => {
  it("counts unread for others and clears on read", async () => {
    const { amy, ben, benId } = await setup();
    const threadId = await amy.mutation(api.messaging.getOrCreateDm, { otherUserId: benId });
    await amy.mutation(api.messaging.sendMessage, { threadId, body: "One" });
    await amy.mutation(api.messaging.sendMessage, { threadId, body: "Two" });
    expect(await ben.query(api.messaging.unreadCount, {})).toBe(2);
    expect(await amy.query(api.messaging.unreadCount, {})).toBe(0);

    // Replying clears the replier's unread and gives the other person one
    await ben.mutation(api.messaging.sendMessage, { threadId, body: "Back" });
    expect(await ben.query(api.messaging.unreadCount, {})).toBe(0);
    expect(await amy.query(api.messaging.unreadCount, {})).toBe(1);

    await amy.mutation(api.messaging.markThreadRead, { threadId });
    expect(await amy.query(api.messaging.unreadCount, {})).toBe(0);
  });

  it("lists the most recently active conversation first", async () => {
    const { amy, benId, calId } = await setup();
    const withBen = await amy.mutation(api.messaging.getOrCreateDm, { otherUserId: benId });
    const withCal = await amy.mutation(api.messaging.getOrCreateDm, { otherUserId: calId });
    await amy.mutation(api.messaging.sendMessage, { threadId: withBen, body: "Older" });
    await pause();
    await amy.mutation(api.messaging.sendMessage, { threadId: withCal, body: "Newer" });
    const list = await amy.query(api.messaging.listMyThreads, {});
    expect(list.map((th) => th._id)).toEqual([withCal, withBen]);

    await pause();
    await amy.mutation(api.messaging.sendMessage, { threadId: withBen, body: "Bump" });
    const after = await amy.query(api.messaging.listMyThreads, {});
    expect(after[0]._id).toBe(withBen);
  });
});

describe("family messaging summaries", () => {
  it("tracks staff unread per person and the waiting-on-staff state", async () => {
    const { t, amy, ben, leadId } = await setup();
    await familyWrites(t, leadId, "Hello");
    await familyWrites(t, leadId, "Are you there?");

    const [row] = await amy.query(api.familyMessaging.staffThreadList, {});
    expect(row.unreadCount).toBe(2);
    expect(row.lastMessage).toBe("Are you there?");
    expect(await t.run((ctx) => staleFamilyThreadCount(ctx, Date.now() + 1000))).toBe(1);

    // Amy reads: her count clears, Ben's stays, and the family is no longer waiting
    await amy.mutation(api.familyMessaging.staffMarkRead, { leadId });
    expect((await amy.query(api.familyMessaging.staffThreadList, {}))[0].unreadCount).toBe(0);
    expect((await ben.query(api.familyMessaging.staffThreadList, {}))[0].unreadCount).toBe(2);
    expect(await t.run((ctx) => staleFamilyThreadCount(ctx, Date.now() + 1000))).toBe(0);
  });

  it("updates the preview when the newest message is deleted", async () => {
    const { t, amy, leadId } = await setup();
    await familyWrites(t, leadId, "First");
    await pause();
    await amy.mutation(api.familyMessaging.staffSendMessage, { leadId, body: "Second" });
    const msgs = await amy.query(api.familyMessaging.staffGetMessages, { leadId });
    expect(msgs.map((m) => m.body)).toEqual(["First", "Second"]);

    await amy.mutation(api.familyMessaging.staffDeleteMessage, { messageId: msgs[1]._id });
    expect((await amy.query(api.familyMessaging.staffThreadList, {}))[0].lastMessage).toBe("First");
  });
});

describe("daily alerts", () => {
  it("does not send the same alert twice in a day", async () => {
    const { t, amyId } = await setup();
    await t.run((ctx) => ctx.db.insert("tasks", { title: "Call pharmacy", status: "todo", priority: "urgent", dueDate: "2020-01-01", assignedTo: amyId, createdBy: amyId }));
    await t.mutation(internal.smartAlerts.runDailyAlerts, {});
    const once = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", amyId)).collect());
    await t.mutation(internal.smartAlerts.runDailyAlerts, {});
    const twice = await t.run((ctx) => ctx.db.query("notifications").withIndex("by_user", (q) => q.eq("userId", amyId)).collect());
    // Amy is both the assignee and an admin, yet gets a single overdue alert
    expect(once.filter((n) => n.type === "task_overdue")).toHaveLength(1);
    expect(twice).toHaveLength(once.length);
  });
});
