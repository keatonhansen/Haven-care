/**
 * Which sign-in the web app uses. Convex Auth (email + password, no outside account) is the
 * default; set VITE_AUTH_PROVIDER=clerk to use Clerk instead. Fixed at build time.
 */
export const AUTH_MODE: "clerk" | "convex" =
  import.meta.env.VITE_AUTH_PROVIDER === "clerk" ? "clerk" : "convex";
