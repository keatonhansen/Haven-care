import { v } from "convex/values";

export const leaveKindValidator = v.union(
  v.literal("hospital"), v.literal("er"), v.literal("rehab"), v.literal("leave"),
);

export const leaveStatusValidator = v.union(
  v.literal("out"), v.literal("returned"), v.literal("did_not_return"),
);
