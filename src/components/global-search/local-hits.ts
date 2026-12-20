import type { LucideIcon } from "lucide-react";
import { matchScore, topMatches } from "@/convex/searchLogic.ts";
import { ALL_NAV_ITEMS, type NavItem } from "@/pages/_lib/nav-items.ts";
import { QUICK_ACTIONS } from "./quick-actions.ts";

/** One row in the search box that lives in the browser (pages and actions, no server call). */
export type LocalHit = { id: string; kind: "action" | "page"; label: string; hint: string; icon: LucideIcon; to: string };

const PAGE_HINT = "Go to page";

/** Actions and pages this person may open that match what they typed. Empty query = suggested actions. */
export function localHits(q: string, canOpen: (item: NavItem) => boolean): { actions: LocalHit[]; pages: LocalHit[] } {
  const pageOpen = (path: string) => {
    const item = ALL_NAV_ITEMS.find((i) => i.to === path);
    return !!item && canOpen(item);
  };
  const allowed = QUICK_ACTIONS.filter((a) => pageOpen(a.page));
  const toHit = (a: (typeof QUICK_ACTIONS)[number]): LocalHit => ({ id: `action:${a.id}`, kind: "action", label: a.label, hint: a.hint, icon: a.icon, to: a.to });

  if (!q.trim()) return { actions: allowed.slice(0, 6).map(toHit), pages: [] };

  const actions = topMatches(
    allowed.flatMap((a) => {
      const score = matchScore(q, a.label, [a.hint, ...a.keywords]);
      return score === null ? [] : [{ item: toHit(a), score }];
    }),
    4,
  );
  const pages = topMatches(
    ALL_NAV_ITEMS.filter(canOpen).flatMap((p) => {
      const score = matchScore(q, p.label, [p.to.replace(/[/-]/g, " ")]);
      return score === null ? [] : [{ item: { id: `page:${p.to}`, kind: "page" as const, label: p.label, hint: PAGE_HINT, icon: p.icon, to: p.to }, score }];
    }),
    6,
  );
  return { actions, pages };
}
