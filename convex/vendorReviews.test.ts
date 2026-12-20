import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import type { Id } from "./_generated/dataModel";
import { poorCutoff, summarize, validateReview } from "./vendorReviewLogic";

describe("vendor review rules", () => {
  it("validates ratings", () => {
    const ok = { visitDate: "2026-06-01", rating: "good" };
    expect(validateReview(ok, "2026-06-15")).toBeNull();
    expect(validateReview({ ...ok, visitDate: "2026-06-16" }, "2026-06-15")).toMatch(/future/);
    expect(validateReview({ ...ok, visitDate: "June 1" }, "2026-06-15")).toMatch(/date/);
    expect(validateReview({ ...ok, rating: "great" }, "2026-06-15")).toMatch(/Good, Fair or Poor/);
    expect(validateReview({ ...ok, rating: "poor", notes: "  " }, "2026-06-15")).toMatch(/what went wrong/);
    expect(validateReview({ ...ok, rating: "poor", notes: "Late" }, "2026-06-15")).toBeNull();
  });

  it("flags poor ratings for 30 days, across month ends", () => {
    expect(poorCutoff("2026-03-15")).toBe("2026-02-13");
    expect(poorCutoff("2026-01-10")).toBe("2025-12-11");
  });

  it("summarizes newest first", () => {
    const s = summarize([
      { rating: "fair", visitDate: "2026-06-10" },
      { rating: "good", visitDate: "2026-06-01" },
      { rating: "good", visitDate: "2026-05-01" },
    ]);
    expect(s).toEqual({ total: 3, good: 2, fair: 1, poor: 0, last: "fair", lastDate: "2026-06-10" });
    expect(summarize([]).last).toBeNull();
  });
});

async function setup(t: ReturnType<typeof convexTest>) {
  const locationId = await t.run((ctx) => ctx.db.insert("locations", { name: "A", slug: "a", isActive: true }));
  const otherLocation = await t.run((ctx) => ctx.db.insert("locations", { name: "B", slug: "b", isActive: true }));
  const make = async (subject: string, role: "maintenance" | "cna", loc: Id<"locations">) => {
    const identity = t.withIdentity({ subject, name: subject, email: `${subject}@example.com` });
    await identity.mutation(api.users.updateCurrentUser, {});
    const me = await identity.query(api.users.getCurrentUser, {});
    await t.run((ctx) => ctx.db.patch(me!._id, { role, locationId: loc }));
    return identity;
  };
  const tech = await make("tech", "maintenance", locationId);
  const vendorId = await tech.mutation(api.vendors.create, { name: "ABC Plumbing", category: "plumbing" });
  return {
    locationId, otherLocation, vendorId, tech,
    aide: await make("aide", "cna", locationId),
    outsider: await make("out", "maintenance", otherLocation),
  };
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const today = daysAgo(0);

describe("vendor reviews", () => {
  it("shows poor ratings for 30 days and only at the rated community", async () => {
    const t = convexTest(schema, modules);
    const { locationId, otherLocation, vendorId, aide, outsider } = await setup(t);
    await aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: daysAgo(2), rating: "poor", notes: "Left a leak" });
    await aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: daysAgo(45), rating: "poor", notes: "Late" });
    await aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: daysAgo(1), rating: "good" });

    const flags = await aide.query(api.vendorReviews.recentPoor, { locationId, today });
    expect(flags.map((f) => f.notes)).toEqual(["Left a leak"]);
    expect(await outsider.query(api.vendorReviews.recentPoor, { locationId: otherLocation, today })).toHaveLength(0);
    expect(await outsider.query(api.vendorReviews.recentPoor, { locationId, today })).toHaveLength(0);

    const mine = await aide.query(api.vendorReviews.forVendor, { vendorId });
    expect(mine?.summary).toMatchObject({ total: 3, good: 1, poor: 2, last: "good" });
    // Another community's staff don't see this community's ratings
    expect((await outsider.query(api.vendorReviews.forVendor, { vendorId }))?.summary.total).toBe(0);
  });

  it("blocks other communities, future dates and inactive vendors", async () => {
    const t = convexTest(schema, modules);
    const { locationId, vendorId, aide, outsider, tech } = await setup(t);
    await expect(outsider.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: today, rating: "good" })).rejects.toThrow(/access/);
    await expect(aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: daysAgo(-5), rating: "good" })).rejects.toThrow(/future/);
    await tech.mutation(api.vendors.update, { id: vendorId, isActive: false });
    await expect(aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: today, rating: "good" })).rejects.toThrow(/inactive/);
  });

  it("lets only the reviewer or maintenance remove a rating, and cleans up when a vendor is deleted", async () => {
    const t = convexTest(schema, modules);
    const { locationId, vendorId, aide, tech } = await setup(t);
    const techs = await tech.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: today, rating: "fair" });
    await expect(aide.mutation(api.vendorReviews.remove, { id: techs })).rejects.toThrow(/wrote it/);
    const aides = await aide.mutation(api.vendorReviews.add, { vendorId, locationId, visitDate: today, rating: "good" });
    await tech.mutation(api.vendorReviews.remove, { id: aides });
    expect((await aide.query(api.vendorReviews.forVendor, { vendorId }))?.summary.total).toBe(1);

    await tech.mutation(api.vendors.remove, { id: vendorId });
    expect(await t.run((ctx) => ctx.db.query("vendor_reviews").collect())).toHaveLength(0);
  });
});
