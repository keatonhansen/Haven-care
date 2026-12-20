import { useCallback, useMemo } from "react";
import { useClerk, useUser as useClerkUser } from "@clerk/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { AUTH_MODE } from "@/lib/auth-mode.ts";

export type AuthUser = { profile: { name?: string; email?: string; sub: string } };

type AuthState = {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: Error | null;
  signin: () => Promise<void>;
  signout: () => Promise<void>;
};

// ---- Clerk ----
function useClerkAppUser(): AuthUser | null {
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

function useClerkAppAuth(): AuthState {
  const clerk = useClerk();
  const { isLoaded } = useClerkUser();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const user = useClerkAppUser();
  const signin = useCallback(async () => {
    clerk.openSignIn();
  }, [clerk]);
  const signout = useCallback(async () => {
    await clerk.signOut();
  }, [clerk]);
  return { user, isAuthenticated, isLoading: !isLoaded || isLoading, error: null, signin, signout };
}

// ---- Convex Auth ----
function useConvexAppUser(): AuthUser | null {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  return useMemo(() => {
    if (!me) return null;
    return { profile: { sub: me._id, name: me.name ?? undefined, email: me.email ?? undefined } };
  }, [me]);
}

function useConvexAppAuth(): AuthState {
  const { signOut } = useAuthActions();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const user = useConvexAppUser();
  const signin = useCallback(async () => {
    window.location.assign("/sign-in");
  }, []);
  const signout = useCallback(async () => {
    await signOut();
  }, [signOut]);
  return { user, isAuthenticated, isLoading, error: null, signin, signout };
}

/** The signed-in person, in the same shape the app used with the old sign-in provider. */
export const useUser: () => AuthUser | null = AUTH_MODE === "convex" ? useConvexAppUser : useClerkAppUser;

/** Sign-in state and actions. Kept to the old provider's shape so screens didn't need changes. */
export const useAuth: () => AuthState = AUTH_MODE === "convex" ? useConvexAppAuth : useClerkAppAuth;
