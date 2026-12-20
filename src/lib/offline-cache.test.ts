import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearOfflineData, hasOfflineSession, readSnapshot, saveSnapshot } from "./offline-cache.ts";

describe("offline cache", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it("returns the last saved copy with its time", () => {
    saveSnapshot("medPass:2026-10-25", [{ resident: "Merla Doe" }]);
    const snap = readSnapshot<{ resident: string }[]>("medPass:2026-10-25");
    expect(snap?.data).toEqual([{ resident: "Merla Doe" }]);
    expect(typeof snap?.savedAt).toBe("string");
  });

  it("only treats a saved, non-null user as an offline session", () => {
    expect(hasOfflineSession()).toBe(false);
    saveSnapshot("currentUser", null);
    expect(hasOfflineSession()).toBe(false);
    saveSnapshot("currentUser", { name: "Keaton" });
    expect(hasOfflineSession()).toBe(true);
  });

  it("drops copies older than a few days when saving", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-20T08:00:00Z"));
    saveSnapshot("rides:2026-10-20", []);
    vi.setSystemTime(new Date("2026-10-25T08:00:00Z"));
    saveSnapshot("rides:2026-10-25", []);
    expect(readSnapshot("rides:2026-10-20")).toBeNull();
    expect(readSnapshot("rides:2026-10-25")).not.toBeNull();
  });

  it("wipes everything on sign out but leaves other app storage alone", () => {
    localStorage.setItem("theme", "dark");
    saveSnapshot("currentUser", { name: "Keaton" });
    saveSnapshot("careChart:2026-10-25:day", []);
    clearOfflineData();
    expect(hasOfflineSession()).toBe(false);
    expect(readSnapshot("careChart:2026-10-25:day")).toBeNull();
    expect(localStorage.getItem("theme")).toBe("dark");
  });
});
