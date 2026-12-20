import { ClerkProvider } from "@clerk/react";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (!publishableKey) {
    return (
      <div className="flex h-svh items-center justify-center p-6 text-center">
        <p className="max-w-md text-sm text-muted-foreground">
          Sign-in isn't set up yet. Add VITE_CLERK_PUBLISHABLE_KEY to .env.local and restart.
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
