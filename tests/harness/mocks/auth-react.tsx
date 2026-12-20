export function ConvexAuthProvider({ children }: any) { return children; }
export function useAuthActions() {
  return { signIn: async () => ({ signingIn: false }), signOut: async () => { (window as any).__signedOut = true; } };
}
