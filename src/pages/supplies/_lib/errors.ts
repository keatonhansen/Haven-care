import { ConvexError } from "convex/values";

/** The server's readable message, or a fallback for unexpected errors. */
export const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? (err.data as { message?: string }).message ?? fallback : fallback;
