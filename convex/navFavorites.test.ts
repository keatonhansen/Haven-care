import { staffTest as convexTest } from "./staff.testkit";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { MAX_FAVORITES, isValidPath, moved, toggled } from "./navFavoritesLogic";

describe("favorite rules", () => {
  it("only accepts in-app menu paths", () => {
    expect(isValidPath("/care-charting")).toBe(true);
    expect(isValidPath("/settings/permissions")).toBe(true);
    expect(isValidPath("https://evil.example")).toBe(false);
    expect(isValidPath("//evil.example")).toBe(false);
    expect(isValidPath("/billing?tab=1")).toBe(false);
  });

  it("toggles and reorders without losing pages", () => {
    expect(toggled(["/a"], "/b")).toEqual(["/a", "/b"]);
    expect(toggled(["/a", "/b"], "/a")).toEqual(["/b"]);
    expect(moved(["/a", "/b", "/c"], "/c", -1)).toEqual(["/a", "/c", "/b"]);
    expect(moved(["/a", "/b"], "/a", -1)).toEqual(["/a", "/b"]);
    expect(moved(["/a"], "/missing", 1)).toEqual(["/a"]);
  });
});

describe("navFavorites", () => {
  it("keeps each person's stars separate and caps the list", async () => {
    const t = convexTest(schema, modules);
    const ann = t.withIdentity({ subject: "ann", name: "Ann" });
    const bob = t.withIdentity({ subject: "bob", name: "Bob" });
    await ann.mutation(api.users.updateCurrentUser, {});
    await bob.mutation(api.users.updateCurrentUser, {});

    await ann.mutation(api.navFavorites.toggle, { path: "/care-charting" });
    await ann.mutation(api.navFavorites.toggle, { path: "/call-lights" });
    await ann.mutation(api.navFavorites.move, { path: "/call-lights", direction: -1 });
    expect(await ann.query(api.navFavorites.mine, {})).toEqual(["/call-lights", "/care-charting"]);
    expect(await bob.query(api.navFavorites.mine, {})).toEqual([]);

    await expect(ann.mutation(api.navFavorites.toggle, { path: "https://x.example" })).rejects.toThrow();
    for (let i = 2; i < MAX_FAVORITES; i++) await ann.mutation(api.navFavorites.toggle, { path: `/p${i}` });
    await expect(ann.mutation(api.navFavorites.toggle, { path: "/one-too-many" })).rejects.toThrow(/up to/);
    // Unstarring still works when full
    await ann.mutation(api.navFavorites.toggle, { path: "/p2" });
    expect((await ann.query(api.navFavorites.mine, {})).length).toBe(MAX_FAVORITES - 1);
  });

  it("requires sign-in to star", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.navFavorites.toggle, { path: "/tasks" })).rejects.toThrow();
    expect(await t.query(api.navFavorites.mine, {})).toEqual([]);
  });
});
