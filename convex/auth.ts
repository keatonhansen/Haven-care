// Sign-in: username + password (Convex Auth). Staff accounts are not open to the
// public: a new sign-up creates a user with NO role, which can do nothing until
// it redeems a one-time invite code an admin created (see staff.redeemInvite).
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

const core = setupConvexAuth({
  component: components.auth,
  // Hard ceiling; the app's own 12-hour rule is enforced in lib/core.ts.
  sessionMaxLifetimeSeconds: 12 * 60 * 60,
  refreshInactivityTimeoutSeconds: 12 * 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = core;

export const { signUpWithUsernamePassword, signInWithUsernamePassword } = setupUsernamePassword(core, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({ createUser: internal.auth.createUser });

export const createUser = internalMutation({
  handler: async (ctx) => {
    return await ctx.db.insert("users", { name: "New staff", active: true });
  },
});
