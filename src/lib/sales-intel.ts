import type { ScoreTier } from "@/convex/leadScore.ts";

export const SOURCE_LABELS: Record<string, string> = {
  website: "Website",
  referral: "Referral",
  walk_in: "Walk-In",
  phone: "Phone",
  social_media: "Social Media",
  hospital: "Hospital",
  other: "Other",
  unknown: "Not set",
};

export const SPEND_SOURCES = ["website", "referral", "walk_in", "phone", "social_media", "hospital", "other"] as const;
export type SpendSource = (typeof SPEND_SOURCES)[number];

export const TIER_META: Record<ScoreTier, { label: string; className: string }> = {
  hot: { label: "Hot", className: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  warm: { label: "Warm", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  cold: { label: "Cold", className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
};

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const formatMoney = (n: number | null) => (n === null ? "-" : usd.format(n));

export const STAGE_LABELS: Record<string, string> = {
  inquiry: "Inquiry", tour: "Tour", application: "Application", approved: "Approved", moved_in: "Moved In", moved_out: "Moved Out",
};
