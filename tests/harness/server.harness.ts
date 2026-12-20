// UI harness backend: runs the real Convex functions (via convex-test) behind a tiny
// HTTP endpoint so the real React screens can be clicked through offline.
// Start: npx vitest run -c tests/harness/vitest.harness.config.ts   (port 3211)
import { test, vi } from "vitest";
import http from "node:http";
import { convexTest } from "convex-test";
import { getFunctionName, makeFunctionReference } from "convex/server";
import { Secret, TOTP } from "otpauth";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";

vi.mock("../../convex/lib/identity", () => ({
  authUserId: async (ctx: any) => (await ctx.auth.getUserIdentity())?.subject ?? null,
}));
const all = import.meta.glob("../../convex/**/*.ts");
const modules = Object.fromEntries(
  Object.entries(all).filter(([k]) => !k.endsWith("/auth.ts")).map(([k, v]) => [k.replace("../../convex/", "../convex/"), v]),
);

test("serve", async () => {
  const t: any = convexTest(schema, modules);
  const seeded = await t.mutation(internal.seed.run, {});
  const users = await t.run(async (ctx: any) => {
    const community = (await ctx.db.query("communities").first())!;
    const mk = (name: string, role: any, title?: string) =>
      ctx.db.insert("users", { name, role, communityId: role === "corporate" ? undefined : community._id, title, active: true });
    return {
      admin: await mk("Ada Admin", "admin", "Executive Director"),
      nurse: await mk("Nia Nurse", "nurse"),
      medtech: await mk("Max MedTech", "med_tech"),
      medtech2: await mk("Mia MedTech", "med_tech"),
      caregiver: await mk("Cal Caregiver", "caregiver"),
      sales: await mk("Sam Sales", "sales"),
      corporate: await mk("Cora Corporate", "corporate"),
      newbie: await ctx.db.insert("users", { name: "New staff", active: true }),
    } as Record<string, string>;
  });
  console.log("HARNESS invite codes", JSON.stringify(seeded.inviteCodes));

  const server = http.createServer(async (req, res) => {
    const body = await new Promise<string>((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
    const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    try {
      const url = new URL(req.url!, "http://x");
      const as = url.searchParams.get("as") ?? "admin";
      const uid = users[as];
      if (url.pathname === "/codes") return send(200, seeded.inviteCodes);
      if (url.pathname === "/totp") {
        const secret = await t.run(async (ctx: any) =>
          (await ctx.db.query("mfa").collect()).find((m: any) => m.userId === uid)?.secret);
        if (!secret) return send(404, { error: "no mfa" });
        const totp = new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 });
        return send(200, { code: totp.generate() });
      }
      const { fn, kind, args } = JSON.parse(body || "{}");
      const ref = makeFunctionReference<any>(fn);
      const who = uid ? t.withIdentity({ subject: uid }) : t;
      const value = kind === "query" ? await who.query(ref, args) : await who.mutation(ref, args);
      send(200, { value: value ?? null });
    } catch (e: any) {
      send(200, { error: { message: String(e?.message ?? e), data: e?.data ?? null } });
    }
  });
  await new Promise<void>((r) => server.listen(3211, "127.0.0.1", r));
  console.log("HARNESS ready on 3211", Object.keys(users).join(","));
  void getFunctionName;
  await new Promise(() => {});
}, 3_600_000);
