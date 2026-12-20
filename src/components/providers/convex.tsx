import { useEffect, useRef } from "react";
import { useAuth as useClerkAuth } from "@clerk/react";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient, useConvexAuth, useMutation } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { api } from "@/convex/_generated/api.js";
import { AUTH_MODE } from "@/lib/auth-mode.ts";

const convexUrl = import.meta.env.VITE_CONVEX_URL ?? "http://localhost:3000";
const convex = new ConvexReactClient(convexUrl);

/** Creates or refreshes the signed-in person's staff record once Convex has their sign-in. */
function SyncCurrentUser() {
  const { isAuthenticated } = useConvexAuth();
  const updateCurrentUser = useMutation(api.users.updateCurrentUser);
  const synced = useRef(false);
  useEffect(() => {
    if (!isAuthenticated) {
      synced.current = false;
      return;
    }
    if (synced.current) return;
    synced.current = true;
    void updateCurrentUser().catch(() => {
      synced.current = false;
    });
  }, [isAuthenticated, updateCurrentUser]);
  return null;
}

export function ConvexProvider({ children }: { children: React.ReactNode }) {
  if (AUTH_MODE === "convex") {
    return (
      <ConvexAuthProvider client={convex}>
        <SyncCurrentUser />
        {children}
      </ConvexAuthProvider>
    );
  }
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useClerkAuth}>
      <SyncCurrentUser />
      {children}
    </ConvexProviderWithClerk>
  );
}
