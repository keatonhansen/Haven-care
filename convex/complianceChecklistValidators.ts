import { v } from "convex/values";

export const complianceCadenceValidator = v.union(
  v.literal("daily"),
  v.literal("weekly"),
  v.literal("monthly"),
  v.literal("quarterly"),
  v.literal("semiannual"),
  v.literal("annual"),
);

export const complianceLinkValidator = v.union(
  v.literal("fridge"),
  v.literal("controlled"),
  v.literal("water"),
  v.literal("fire_drill"),
  v.literal("disaster_drill"),
  v.literal("qa_meeting"),
);
