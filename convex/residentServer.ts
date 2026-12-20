import { ConvexError, v } from "convex/values";
import {
  action as rawAction,
  internalQuery,
  mutation as rawMutation,
  query as rawQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel.d.ts";
import { getCurrentUser } from "./locationScope.ts";
import { activeSessionFor } from "./staffSessions.ts";
import { activeBreakGlass, normallyCanOpen, seesFullRecord } from "./securityAccess.ts";

/**
 * Drop-in replacements for `query`, `mutation` and `action` that put every public function in a
 * resident module behind the same rules as the resident record itself:
 *
 *  1. The caller is staff with a role, an active account and an unlocked, MFA-verified session.
 *  2. Every id in the arguments is checked. A resident id must be in the caller's community
 *     (corporate: any), or covered by an active break-glass grant. Any other record id is looked
 *     up: if it belongs to a resident (`leadId`), that resident is checked; if it belongs to a
 *     community (`locationId`), it must be the caller's. A community id must be the caller's.
 *  3. Query results are filtered: any row that belongs to a resident the caller can't open
 *     (`leadId`, or a resident record itself) is removed, at any depth.
 *
 * Two levels: "clinical" (default) also hides residents from roles that don't see full records
 * (maintenance); "operational" is for screens maintenance works from (work orders, rooms, ...),
 * where community scope alone applies.
 *
 * When a query is refused it does not throw: the app has no error boundary, and the screen
 * behind the lock cover stays mounted, so a throw would blank the page. Instead it returns an
 * empty value of the same shape (lists empty, numbers 0, text blank), so nothing leaks and
 * nothing crashes. Mutations and actions throw.
 *
 * Functions that serve people who are not staff (family portal, physician links, signing links,
 * the visitor kiosk, public forms) use `publicQuery` / `publicMutation` / `publicAction`, which are
 * the unwrapped builders: they keep their own token or portal checks.
 */

export type ScopeLevel = "clinical" | "operational";
type Ctx = QueryCtx | MutationCtx;
type IdRef = { table: string; id: string };

const deny = (code: string, message: string): never => {
  throw new ConvexError({ code, message });
};

/** Staff with a role, an active account and an unlocked session; otherwise the reason they aren't. */
export async function staffCaller(ctx: Ctx): Promise<{ user: Doc<"users"> } | { code: string; message: string }> {
  const user = await getCurrentUser(ctx);
  if (!user) return { code: "UNAUTHENTICATED", message: "Not authenticated" };
  if (!user.role) return { code: "FORBIDDEN", message: "An administrator has not assigned your role yet." };
  if (user.isActive === false) return { code: "FORBIDDEN", message: "This account is turned off." };
  if (!(await activeSessionFor(ctx, user._id))) {
    return { code: "SESSION_REQUIRED", message: "Unlock the screen (or sign in with your authenticator code) to see resident information." };
  }
  return { user };
}

/** Every id in the arguments, with its table, found by walking the argument validators. */
export function collectIds(validator: unknown, value: unknown, out: IdRef[] = []): IdRef[] {
  if (value === undefined || value === null || !validator || typeof validator !== "object") return out;
  const val = validator as {
    kind?: string; tableName?: string; element?: unknown; fields?: Record<string, unknown>;
    members?: unknown[]; value?: unknown;
  };
  switch (val.kind) {
    case "id":
      if (typeof value === "string" && val.tableName) out.push({ table: val.tableName, id: value });
      break;
    case "array":
      if (Array.isArray(value)) for (const item of value) collectIds(val.element, item, out);
      break;
    case "object":
      if (typeof value === "object" && val.fields) {
        for (const [key, field] of Object.entries(val.fields)) collectIds(field, (value as Record<string, unknown>)[key], out);
      }
      break;
    case "union":
      for (const member of val.members ?? []) collectIds(member, value, out);
      break;
    case "record":
      if (typeof value === "object") for (const item of Object.values(value as object)) collectIds(val.value, item, out);
      break;
  }
  return out;
}

const argsValidator = (args: unknown) =>
  args && typeof args === "object" && (args as { kind?: string }).kind === undefined
    ? { kind: "object", fields: args as Record<string, unknown> }
    : args;

/** Decides, with a per-call cache, whether the caller may see a given resident. */
function residentGate(ctx: Ctx, user: Doc<"users">, level: ScopeLevel) {
  const cache = new Map<string, Promise<boolean>>();
  const decide = async (leadId: Id<"leads">): Promise<boolean> => {
    const lead = await ctx.db.get(leadId);
    if (!lead) return true; // a missing resident is the handler's own "not found"
    const normal = normallyCanOpen(user, lead) && (level === "operational" || seesFullRecord(user));
    return normal || !!(await activeBreakGlass(ctx, user._id, lead._id));
  };
  return (leadId: Id<"leads">) => {
    let hit = cache.get(leadId);
    if (!hit) cache.set(leadId, (hit = decide(leadId)));
    return hit;
  };
}

const ownCommunity = (user: Doc<"users">, locationId: unknown) =>
  user.role === "corporate" || (typeof locationId === "string" && locationId === user.locationId);

/** The first id in the arguments the caller may not use, or null when all are fine. */
export async function firstForbiddenId(ctx: Ctx, user: Doc<"users">, refs: IdRef[], level: ScopeLevel): Promise<IdRef | null> {
  const mayOpen = residentGate(ctx, user, level);
  for (const ref of refs) {
    if (ref.table === "users" || ref.table === "staff_sessions" || ref.table.startsWith("_")) continue;
    const id = ctx.db.normalizeId(ref.table as "leads", ref.id);
    if (!id) continue;
    if (ref.table === "leads") {
      if (!(await mayOpen(id))) return ref;
      continue;
    }
    if (ref.table === "locations") {
      if (!ownCommunity(user, ref.id)) return ref;
      continue;
    }
    const doc = (await ctx.db.get(id as unknown as Id<"leads">)) as Record<string, unknown> | null;
    if (!doc) continue;
    const leadId = typeof doc.leadId === "string" ? ctx.db.normalizeId("leads", doc.leadId) : null;
    if (leadId) {
      if (!(await mayOpen(leadId))) return ref;
    } else if (typeof doc.locationId === "string" && !ownCommunity(user, doc.locationId)) {
      return ref;
    }
  }
  return null;
}

/** Removes, at any depth, rows that belong to a resident the caller can't open. */
export async function filterResult(ctx: Ctx, user: Doc<"users">, result: unknown, level: ScopeLevel): Promise<unknown> {
  const mayOpen = residentGate(ctx, user, level);
  const residentOf = (row: unknown): Id<"leads"> | null => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const r = row as Record<string, unknown>;
    if (typeof r.leadId === "string") {
      const id = ctx.db.normalizeId("leads", r.leadId);
      if (id) return id;
    }
    return typeof r._id === "string" ? ctx.db.normalizeId("leads", r._id) : null;
  };
  const walk = async (node: unknown): Promise<unknown> => {
    if (Array.isArray(node)) {
      const kept: unknown[] = [];
      for (const item of node) {
        const leadId = residentOf(item);
        if (leadId && !(await mayOpen(leadId))) continue;
        kept.push(await walk(item));
      }
      return kept;
    }
    if (node && typeof node === "object" && !(node instanceof ArrayBuffer)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(node)) out[k] = await walk(val);
      return out;
    }
    return node;
  };
  const top = residentOf(result);
  if (top && !(await mayOpen(top))) return emptyLike(result);
  return walk(result);
}

const looksLikeId = (s: string) => /^[a-z0-9]{31,37}$/.test(s);

/** The same shape with nothing in it: lists empty, numbers 0, text blank, flags false. Ids are kept so screens don't query with a blank id. */
export function emptyLike(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return [];
  switch (typeof value) {
    case "number": return 0;
    case "bigint": return BigInt(0);
    case "boolean": return false;
    case "string": return looksLikeId(value) ? value : "";
  }
  if (value instanceof ArrayBuffer) return new ArrayBuffer(0);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(value)) out[k] = emptyLike(val);
    return out;
  }
  return null;
}

// The builders accept either a handler or { args, handler, ... }.
type AnyDef = ((ctx: unknown, args: unknown) => unknown) | { args?: unknown; handler: (ctx: unknown, args: unknown) => unknown };
const split = (def: AnyDef) => (typeof def === "function" ? { rest: {}, args: undefined, handler: def } : { rest: def, args: def.args, handler: def.handler });

function scopedQuery(level: ScopeLevel): typeof rawQuery {
  return ((def: AnyDef) => {
    const { rest, args, handler } = split(def);
    return rawQuery({
      ...rest,
      ...(args !== undefined ? { args } : {}),
      handler: async (ctx: QueryCtx, a: Record<string, unknown>) => {
        const caller = await staffCaller(ctx);
        const refused = !("user" in caller)
          || !!(await firstForbiddenId(ctx, caller.user, collectIds(argsValidator(args), a), level));
        let result: unknown;
        try {
          result = await handler(ctx, a);
        } catch (e) {
          if (refused) return null;
          throw e;
        }
        if (refused) return emptyLike(result);
        return filterResult(ctx, (caller as { user: Doc<"users"> }).user, result, level);
      },
    } as never);
  }) as unknown as typeof rawQuery;
}

function scopedMutation(level: ScopeLevel): typeof rawMutation {
  return ((def: AnyDef) => {
    const { rest, args, handler } = split(def);
    return rawMutation({
      ...rest,
      ...(args !== undefined ? { args } : {}),
      handler: async (ctx: MutationCtx, a: Record<string, unknown>) => {
        const caller = await staffCaller(ctx);
        if (!("user" in caller)) return deny(caller.code, caller.message);
        if (await firstForbiddenId(ctx, caller.user, collectIds(argsValidator(args), a), level)) {
          return deny("NOT_FOUND", "That record isn't in your community.");
        }
        return handler(ctx, a);
      },
    } as never);
  }) as unknown as typeof rawMutation;
}

function scopedAction(level: ScopeLevel): typeof rawAction {
  return ((def: AnyDef) => {
    const { rest, args, handler } = split(def);
    return rawAction({
      ...rest,
      ...(args !== undefined ? { args } : {}),
      handler: async (ctx: { runQuery: (ref: unknown, a: unknown) => Promise<unknown> }, a: Record<string, unknown>) => {
        const refs = collectIds(argsValidator(args), a);
        const verdict = (await ctx.runQuery(internal.residentServer.callerMay, { refs, level })) as { ok: boolean; code: string; message: string };
        if (!verdict.ok) return deny(verdict.code, verdict.message);
        return handler(ctx, a);
      },
    } as never);
  }) as unknown as typeof rawAction;
}

/** Actions can't read the database, so they ask here (the caller's identity carries over). */
export const callerMay = internalQuery({
  args: {
    refs: v.array(v.object({ table: v.string(), id: v.string() })),
    level: v.union(v.literal("clinical"), v.literal("operational")),
  },
  handler: async (ctx, { refs, level }) => {
    const caller = await staffCaller(ctx);
    if (!("user" in caller)) return { ok: false, ...caller };
    if (await firstForbiddenId(ctx, caller.user, refs, level)) {
      return { ok: false, code: "NOT_FOUND", message: "That record isn't in your community." };
    }
    return { ok: true, code: "", message: "" };
  },
});

/** Clinical resident modules (default). */
export const query = scopedQuery("clinical");
export const mutation = scopedMutation("clinical");
export const action = scopedAction("clinical");

/** Operational modules that maintenance works from: community scope only. */
export const opsQuery = scopedQuery("operational");
export const opsMutation = scopedMutation("operational");
export const opsAction = scopedAction("operational");

/** Unwrapped, for functions whose callers are not staff (family, physicians, signers, kiosk, public forms). */
export const publicQuery = rawQuery;
export const publicMutation = rawMutation;
export const publicAction = rawAction;
