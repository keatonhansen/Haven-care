import { v } from "convex/values";

// Pure rules for staff shout-outs, shared by the backend, tests and the page.

export const VALUES = ["teamwork", "compassion", "above_and_beyond", "reliability", "safety", "positivity"] as const;
export type ShoutoutValue = (typeof VALUES)[number];
export const valueValidator = v.union(...VALUES.map((x) => v.literal(x)));

export const VALUE_LABELS: Record<ShoutoutValue, string> = {
  teamwork: "Teamwork",
  compassion: "Compassion",
  above_and_beyond: "Above and beyond",
  reliability: "Reliability",
  safety: "Safety first",
  positivity: "Positivity",
};

export const MESSAGE_MAX = 280;
/** Keeps the board meaningful and stops accidental floods. */
export const DAILY_LIMIT = 20;

export function validateMessage(message: string): string | null {
  const text = message.trim();
  if (!text) return "Write a short note about what they did";
  if (text.length > MESSAGE_MAX) return `Keep it under ${MESSAGE_MAX} characters`;
  return null;
}

type Given = { toUserId: string; toName: string; fromUserId: string; value: ShoutoutValue };

export type Highlight = { userId: string; name: string; count: number; topValue: ShoutoutValue };

/** Most-recognized people for a period: most shout-outs first, ties broken by name. */
export function rankRecipients(items: Given[], limit = 5): Highlight[] {
  const byUser = new Map<string, { name: string; count: number; values: Map<ShoutoutValue, number> }>();
  for (const s of items) {
    const entry = byUser.get(s.toUserId) ?? { name: s.toName, count: 0, values: new Map() };
    entry.count += 1;
    entry.values.set(s.value, (entry.values.get(s.value) ?? 0) + 1);
    byUser.set(s.toUserId, entry);
  }
  return [...byUser.entries()]
    .map(([userId, e]) => {
      // The value they were recognized for most often (first in VALUES order on a tie)
      const topValue = VALUES.reduce((best, val) => ((e.values.get(val) ?? 0) > (e.values.get(best) ?? 0) ? val : best), VALUES[0]);
      return { userId, name: e.name, count: e.count, topValue };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** How often each value came up, in display order. */
export function countValues(items: Pick<Given, "value">[]): Record<ShoutoutValue, number> {
  const counts = Object.fromEntries(VALUES.map((x) => [x, 0])) as Record<ShoutoutValue, number>;
  for (const s of items) counts[s.value] += 1;
  return counts;
}
