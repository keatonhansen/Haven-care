import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import type { Id } from "./_generated/dataModel";
import { convexAuthToken } from "./authIdentity";

/**
 * Convex Auth: email + password sign-in that needs no outside account. Used when the app is built
 * with VITE_AUTH_PROVIDER=convex (the fallback to Clerk). Its users are Haven's own `users` rows,
 * filed under "<site>|<userId>" so every by_token lookup finds them (see authIdentity.ts).
 */
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Password],
  jwt: {
    // Convex Auth tokens carry only an id, so add the name and email Haven reads from the sign-in.
    customClaims: async (ctx, { userId }) => {
      const user = await ctx.db.get(userId as Id<"users">);
      return {
        email: user?.email,
        name: user?.name,
        // Only claimed when proven. Password sign-up doesn't verify email, so it stays unset
        // (not false): the first-admin bootstrap then relies on the deployment being fresh.
        ...(user?.emailVerificationTime ? { email_verified: true } : {}),
      };
    },
  },
  callbacks: {
    async createOrUpdateUser(ctx, args) {
      if (args.existingUserId) return args.existingUserId;
      const email = typeof args.profile.email === "string" ? args.profile.email.trim().toLowerCase() : undefined;
      const name = typeof args.profile.name === "string" ? args.profile.name : undefined;
      const userId = await ctx.db.insert("users", { tokenIdentifier: "pending", email, name });
      await ctx.db.patch(userId, { tokenIdentifier: convexAuthToken(userId) });
      return userId;
    },
  },
});
