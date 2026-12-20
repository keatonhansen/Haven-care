import type { ReactNode } from "react";
import { useConvexAuth } from "convex/react";
import { useOnline } from "@/hooks/use-online.ts";
import { hasOfflineSession } from "@/lib/offline-cache.ts";

type Props = { children: ReactNode; loading: ReactNode; signedOut: ReactNode };

/**
 * Like Authenticated/AuthLoading/Unauthenticated, but when the device is offline and a
 * staff member signed in here before, it shows the app so saved data can be read.
 * The backend still checks sign-in for every read and change once reconnected.
 */
export default function StaffAuthGate({ children, loading, signedOut }: Props) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const online = useOnline();
  if (isAuthenticated || (!online && hasOfflineSession())) return <>{children}</>;
  if (isLoading) return <>{loading}</>;
  return <>{signedOut}</>;
}
