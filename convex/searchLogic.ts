/** Shared matching rules for the global search box (used by the backend and the browser). */

export const MIN_QUERY = 2;
export const MAX_PER_GROUP = 8;

export const searchTokens = (q: string) => q.toLowerCase().trim().split(/\s+/).filter(Boolean);

/**
 * How well a record matches: null when some word is missing, higher is better.
 * Every typed word must appear in the title or one of the extra fields.
 */
export function matchScore(q: string, title: string, extras: (string | undefined)[] = []): number | null {
  const words = searchTokens(q);
  if (words.length === 0) return null;
  const t = title.toLowerCase();
  const rest = extras.filter((e): e is string => !!e).map((e) => e.toLowerCase());
  for (const w of words) {
    if (!t.includes(w) && !rest.some((r) => r.includes(w))) return null;
  }
  const full = words.join(" ");
  if (t.startsWith(full)) return 3;
  const titleWords = t.split(/\s+/);
  if (words.every((w) => titleWords.some((tw) => tw.startsWith(w)))) return 2;
  return 1;
}

/** Keep the best matches, best first (stable for ties). */
export function topMatches<T>(items: { item: T; score: number }[], limit = MAX_PER_GROUP): T[] {
  return items
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}
