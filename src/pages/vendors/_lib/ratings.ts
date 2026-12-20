import type { Rating } from "@/convex/vendorReviewLogic.ts";

/** Fixed light tints: the app palette stays light, so dark-only tints are unreadable. */
export const RATING_STYLE: Record<Rating, string> = {
  good: "bg-emerald-50 text-emerald-800 border-emerald-200",
  fair: "bg-amber-50 text-amber-900 border-amber-200",
  poor: "bg-red-50 text-red-800 border-red-200",
};

/** Selected state for the rating picker buttons. */
export const RATING_ACTIVE: Record<Rating, string> = {
  good: "bg-emerald-700 text-white border-emerald-600",
  fair: "bg-amber-700 text-white border-amber-500",
  poor: "bg-red-600 text-white border-red-600",
};
