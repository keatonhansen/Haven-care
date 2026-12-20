import { ConvexError } from "convex/values";

/** The server's plain-English message for a refused call, or a generic one. */
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError && e.data && typeof e.data === "object" && "message" in e.data) return String((e.data as any).message);
  return "Something went wrong. Try again.";
}
export function errorCode(e: unknown): string | null {
  if (e instanceof ConvexError && e.data && typeof e.data === "object" && "code" in e.data) return String((e.data as any).code);
  return null;
}
