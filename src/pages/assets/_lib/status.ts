import type { AssetStatus } from "@/convex/assetLogic.ts";

export const STATUS_TONE: Record<AssetStatus, string> = {
  in_service: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  needs_repair: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  out_of_service: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  retired: "bg-muted text-muted-foreground",
};

export const dollars = (cents: number) => `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Link a phone camera opens when it scans an asset tag. */
export const assetUrl = (id: string) => `${window.location.origin}/assets/${id}`;
