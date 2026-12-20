import { ConvexError } from "convex/values";

export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ConvexError) {
    const data = err.data as { message?: string };
    return data.message ?? fallback;
  }
  return fallback;
}
