import { useCallback, useMemo } from "react";
import { useClerk, useUser as useClerkUser } from "@clerk/react";
import { useConvexAuth } from "convex/react";

export type AuthUser = { profile: { name?: string; email?: string; sub: string } };

/** The signed-in person, in the same shape the app used with the old sign-in provider. */
export function useUser(): AuthUser | null {
  const { user } = useClerkUser();
  return useMemo(() => {
    if (!user) return null;
    return {
      profile: {
        sub: user.id,
        name: user.fullName ?? undefined,
        email: user.primaryEmailAddress?.emailAddress ?? undefined,
      },
    };
  }, [user]);
}

/** Sign-in state and actions. Kept to the old provider's shape so screens didn't need changes. */
export function useAuth() {
  const clerk = useClerk();
  const { isLoaded } = useClerkUser();
  const { isAuthenticated, isLoading: convexLoading } = useConvexAuth();
  const user = useUser();
  const signin = useCallback(async () => {
    clerk.openSignIn();
  }, [clerk]);
  const signout = useCallback(async () => {
    await clerk.signOut();
  }, [clerk]);
  return {
    user,
    isAuthenticated,
    isLoading: !isLoaded || convexLoading,
    error: null as Error | null,
    signin,
    signout,
  };
}
