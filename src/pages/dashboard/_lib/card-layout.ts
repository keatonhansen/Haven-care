import type { CardKey } from "./role-home.ts";

/** Cards that always keep their full tile: they show a rate or a breakdown, not a single count. */
export const ALWAYS_FULL: ReadonlySet<CardKey> = new Set<CardKey>(["occupancy", "meds"]);

/**
 * Splits the role's cards into full tiles and slim one-line rows.
 * A count card at 0 has nothing to act on, so it drops to the compact strip; order is kept.
 */
export function partitionCards(keys: CardKey[], counts: Partial<Record<CardKey, number>>) {
  const full: CardKey[] = [];
  const quiet: CardKey[] = [];
  for (const k of keys) {
    if (!ALWAYS_FULL.has(k) && (counts[k] ?? 0) === 0) quiet.push(k);
    else full.push(k);
  }
  return { full, quiet };
}
