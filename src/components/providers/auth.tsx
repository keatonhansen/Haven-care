import { ClerkProvider } from "@clerk/react";
import { AUTH_MODE } from "@/lib/auth-mode.ts";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Convex Auth's provider wraps the Convex client itself (see convex.tsx)
  if (AUTH_MODE === "convex") return <>{children}</>;
  if (!publishableKey) {
    return (
      <div className="flex h-svh items-center justify-center p-6 text-center">
        <p className="max-w-md text-sm text-muted-foreground">
          Sign-in isn't set up yet. Add VITE_CLERK_PUBLISHABLE_KEY to .env.local and restart, or set
          VITE_AUTH_PROVIDER=convex to sign in with email and password.
        </p>
      </div>
    );
  }
  return (
    <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
      {children}
    </ClerkProvider>
  );
}
