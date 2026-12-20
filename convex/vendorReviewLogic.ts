// Vendor visit ratings. A Poor rating stays flagged for POOR_FLAG_DAYS so managers notice it.

export const RATINGS = ["good", "fair", "poor"] as const;
export type Rating = (typeof RATINGS)[number];
export const RATING_LABEL: Record<Rating, string> = { good: "Good", fair: "Fair", poor: "Poor" };

export const POOR_FLAG_DAYS = 30;
export const MAX_REVIEW_NOTES = 1000;
/** How many recent reviews the vendor card summary looks at. */
export const SUMMARY_WINDOW = 20;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** The calendar day POOR_FLAG_DAYS before `today`; ratings on or after it are still flagged. */
export function poorCutoff(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - POOR_FLAG_DAYS);
  return d.toISOString().slice(0, 10);
}

export type ReviewInput = { visitDate: string; rating: string; notes?: string };

export function validateReview(r: ReviewInput, latestAllowed: string): string | null {
  if (!isDay(r.visitDate) || r.visitDate < "2000-01-01") return "Enter the visit date";
  if (r.visitDate > latestAllowed) return "The visit date can't be in the future";
  if (!(RATINGS as readonly string[]).includes(r.rating)) return "Pick Good, Fair or Poor";
  const notes = r.notes?.trim() ?? "";
  if (r.rating === "poor" && !notes) return "Add a note about what went wrong";
  if (notes.length > MAX_REVIEW_NOTES) return "Notes are too long";
  return null;
}

export type RatingSummary = { total: number; good: number; fair: number; poor: number; last: Rating | null; lastDate: string | null };

/** Counts over the given reviews, which must be newest first. */
export function summarize(reviews: { rating: Rating; visitDate: string }[]): RatingSummary {
  const s: RatingSummary = { total: reviews.length, good: 0, fair: 0, poor: 0, last: null, lastDate: null };
  for (const r of reviews) s[r.rating] += 1;
  if (reviews[0]) {
    s.last = reviews[0].rating;
    s.lastDate = reviews[0].visitDate;
  }
  return s;
}
