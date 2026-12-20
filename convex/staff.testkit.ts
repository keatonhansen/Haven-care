/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { getCurrentUser } from "./locationScope.ts";
import { activeSessionFor } from "./staffSessions.ts";

/**
 * Test harness for feature tests that are about business rules, not about sign-in.
 *
 * Every staff function in a resident module needs an unlocked, MFA-verified session (see
 * `residentServer.ts`), as a real staff member has after signing in. This wraps `convexTest` so
 * that, just before each call made through `withIdentity(...)`, the signed-in user gets such a
 * session if they don't have an active one (including after a test moves the fake clock past the
 * idle lock). Users without a role or an account still get nothing, so role rules stay real.
 *
 * Tests that check the session and lock rules themselves (security, securityMilestone,
 * reviewHoles, residentScope) use plain `convexTest` and create sessions by hand.
 */
export function staffTest(...args: Parameters<typeof convexTest>) {
  const t = convexTest(...args);
  const withIdentity = t.withIdentity.bind(t);
  t.withIdentity = ((identity: Parameters<typeof withIdentity>[0]) => {
    const as = withIdentity(identity);
    const ensureSession = () =>
      as.run(async (ctx) => {
        const user = await getCurrentUser(ctx);
        if (!user || !user.role || user.isActive === false) return;
        if (await activeSessionFor(ctx, user._id)) return;
        const now = Date.now();
        await ctx.db.insert("staff_sessions", { userId: user._id, startedAt: now, lastActivityAt: now, mfaVerifiedAt: now });
      });
    const wrap = <F extends (...a: never[]) => Promise<unknown>>(fn: F): F =>
      (async (...a: Parameters<F>) => {
        await ensureSession();
        return fn(...a);
      }) as F;
    as.query = wrap(as.query.bind(as));
    as.mutation = wrap(as.mutation.bind(as));
    as.action = wrap(as.action.bind(as));
    return as;
  }) as typeof t.withIdentity;
  return t;
}
