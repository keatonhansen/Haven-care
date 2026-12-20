/// <reference types="vite/client" />
import { expect, vi } from "vitest";
import { convexTest } from "convex-test";
import { Secret, TOTP } from "otpauth";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";

// Stand in for Convex Auth: the test identity's subject is the users row id.
vi.mock("../convex/lib/identity", () => ({
  authUserId: async (ctx: any) => (await ctx.auth.getUserIdentity())?.subject ?? null,
}));

// auth.ts wires up Convex Auth's components, which tests don't load.
const all = import.meta.glob("../convex/**/*.ts");
export const modules = Object.fromEntries(Object.entries(all).filter(([k]) => !k.endsWith("/auth.ts")));
export const MIN = 60_000;


export async function setup() {
  const t: any = convexTest(schema, modules);
  const ids = await t.run(async (ctx: any) => {
    const abbington = await ctx.db.insert("communities", { name: "The Abbington", timezone: "America/Denver" });
    const other = await ctx.db.insert("communities", { name: "Other Community", timezone: "America/Denver" });
    const mk = (name: string, role: any, communityId: any, title?: string) =>
      ctx.db.insert("users", { name, role, communityId, title, active: true });
    const ids = {
      abbington,
      other,
      corp: await mk("Cora Corporate", "corporate", undefined),
      admin: await mk("Ada Admin", "admin", abbington),
      ed: await mk("Eve Director", "admin", abbington, "Executive Director"),
      nurse: await mk("Nia Nurse", "nurse", abbington),
      medtech: await mk("Max MedTech", "med_tech", abbington),
      medtech2: await mk("Mia MedTech", "med_tech", abbington),
      caregiver: await mk("Cal Caregiver", "caregiver", abbington),
      sales: await mk("Sam Sales", "sales", abbington),
      otherNurse: await mk("Olly OtherNurse", "nurse", other),
      noRole: await ctx.db.insert("users", { name: "New staff", active: true }),
      resident: "" as any,
      residentOther: "" as any,
    };
    const base = { status: "active", allergies: [], nkda: true, codeStatus: "full_code", emergencyContacts: [] } as const;
    ids.resident = await ctx.db.insert("residents", {
      ...base, communityId: abbington, firstName: "Fake", lastName: "Resident", room: "101",
      dateOfBirth: "1938-04-02", ssn: "000-00-1234", diagnoses: ["Fake diagnosis A", "Fake diagnosis B"],
      nkda: false, allergies: ["Penicillin"],
    });
    ids.residentOther = await ctx.db.insert("residents", {
      ...base, communityId: other, firstName: "Other", lastName: "Resident", room: "201", dateOfBirth: "1940-01-01", diagnoses: [],
    });
    return ids;
  });
  return { t, ids };
}

/** Sign in as a user, enroll MFA and set a PIN. */
export async function signIn(t: any, userId: string, pin = "2580") {
  const as = t.withIdentity({ subject: userId });
  const { sessionId } = await as.mutation(api.sessions.start, { clientInfo: "vitest" });
  const { otpauthUri } = await as.mutation(api.mfa.beginEnrollment, { sessionId });
  const secret = Secret.fromBase32(new URL(otpauthUri).searchParams.get("secret")!);
  const totp = new TOTP({ secret, digits: 6, period: 30 });
  await as.mutation(api.mfa.confirmEnrollment, { sessionId, code: totp.generate({ timestamp: Date.now() }) });
  await as.mutation(api.sessions.setPin, { sessionId, pin });
  return { as, sessionId, totp };
}

// ---------- Shared test clock and assertions ----------
export const T0 = Date.parse("2026-12-15T15:00:00Z"); // 08:00 in St. George (America/Denver)
export const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
export async function rejects(p: Promise<unknown>, c: string) {
  try { await p; } catch (e: any) { expect(e?.data?.code).toBe(c); return; }
  throw new Error(`expected ${c}, but the call succeeded`);
}

export function newResident(over: Record<string, unknown> = {}) {
  return {
    firstName: "Test", lastName: "Person", room: "110", status: "active" as const, dateOfBirth: "1940-02-02", diagnoses: [],
    allergies: [], nkda: true, codeStatus: "full_code" as const, emergencyContacts: [], ...over,
  };
}
