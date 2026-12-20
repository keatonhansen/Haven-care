import { v } from "convex/values";

export const infectionTypeValidator = v.union(
  v.literal("uti"), v.literal("respiratory"), v.literal("covid"), v.literal("influenza"),
  v.literal("gi"), v.literal("skin"), v.literal("eye"), v.literal("other"),
);

export const isolationTypeValidator = v.union(
  v.literal("standard"), v.literal("contact"), v.literal("droplet"), v.literal("airborne"),
);

export const infectionPersonTypeValidator = v.union(v.literal("resident"), v.literal("staff"));

export const infectionStatusValidator = v.union(v.literal("active"), v.literal("resolved"));
