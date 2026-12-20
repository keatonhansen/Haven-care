import { useState } from "react";
import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CornerDownLeft, Search, User, UserCheck, UsersRound, Wrench, X, Zap, type LucideIcon } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { SearchResult } from "@/convex/search.ts";
import { MIN_QUERY } from "@/convex/searchLogic.ts";
import { useDebounce } from "@/hooks/use-debounce.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useNavAccess } from "@/pages/_lib/use-nav-access.ts";
import { cn } from "@/lib/utils.ts";
import { localHits } from "./local-hits.ts";

type Row = { id: string; label: string; hint: string; icon: LucideIcon; to: string };
type Group = { key: string; title: string; rows: Row[] };

const RECORD_GROUPS: { type: SearchResult["type"]; title: string; icon: LucideIcon }[] = [
  { type: "resident", title: "Residents", icon: UserCheck },
  { type: "staff", title: "Staff", icon: UsersRound },
  { type: "lead", title: "Leads", icon: User },
  { type: "work_order", title: "Work orders", icon: Wrench },
];

type Props = { open: boolean; onClose: () => void };

/** The ⌘K box: pages, quick actions, people and work orders, limited to what this person can open. */
export default function GlobalSearch({ open, onClose }: Props) {
  // Mounted only while open, so it starts fresh each time and runs no queries when closed
  return open ? <SearchPanel onClose={onClose} /> : null;
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { canOpen } = useNavAccess();
  const { filterId } = useHomeCommunity();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [debounced] = useDebounce(query.trim(), 200);
  const searching = debounced.length >= MIN_QUERY;

  const records = useQuery(api.search.globalSearch, searching ? { q: debounced, locationId: filterId } : "skip");
  const { actions, pages } = localHits(query, canOpen);

  const groups: Group[] = [
    { key: "actions", title: query.trim() ? "Actions" : "Quick actions", rows: actions },
    { key: "pages", title: "Pages", rows: pages },
    ...RECORD_GROUPS.map((g) => ({
      key: g.type,
      title: g.title,
      rows: (searching ? records ?? [] : [])
        .filter((r) => r.type === g.type)
        .map((r) => ({ id: r.id, label: r.title, hint: r.subtitle, icon: g.icon, to: r.url })),
    })),
  ].filter((g) => g.rows.length > 0);
  const flat = groups.flatMap((g) => g.rows);
  const activeIdx = Math.min(active, Math.max(flat.length - 1, 0));

  const go = (row: Row) => {
    navigate(row.to);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(activeIdx + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(activeIdx - 1, 0));
    } else if (e.key === "Enter" && flat[activeIdx]) {
      e.preventDefault();
      go(flat[activeIdx]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  const loadingRecords = searching && records === undefined;
  const nothing = query.trim().length > 0 && flat.length === 0 && !loadingRecords && (searching || debounced === query.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-3" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-label="Search"
        className="relative w-full max-w-xl bg-background rounded-xl shadow-2xl border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Search residents, staff, pages, or type an action…"
            aria-label="Search"
            className="flex-1 min-w-0 bg-transparent text-base sm:text-sm outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button onClick={() => setQuery("")} aria-label="Clear search" className="cursor-pointer text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex h-5 items-center rounded border bg-muted px-1.5 text-[10px] font-medium text-muted-foreground">ESC</kbd>
        </div>

        <div className="max-h-[min(460px,70vh)] overflow-y-auto pb-1">
          {groups.map((g) => (
            <div key={g.key}>
              <p className="flex items-center gap-1.5 px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {g.key === "actions" && <Zap className="w-3 h-3 text-primary" />}
                {g.title}
              </p>
              {g.rows.map((row) => {
                const idx = flat.indexOf(row);
                const isActive = idx === activeIdx;
                const Icon = row.icon;
                return (
                  <button
                    key={row.id}
                    onClick={() => go(row)}
                    onMouseMove={() => setActive(idx)}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-2 text-left cursor-pointer transition-colors",
                      isActive ? "bg-accent" : "hover:bg-accent/50",
                    )}
                  >
                    <span className={cn(
                      "w-7 h-7 rounded-md flex items-center justify-center shrink-0",
                      g.key === "actions" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium truncate">{row.label}</span>
                      <span className="block text-xs text-muted-foreground truncate capitalize">{row.hint}</span>
                    </span>
                    {isActive && <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
                  </button>
                );
              })}
            </div>
          ))}

          {loadingRecords && <p className="px-4 py-3 text-sm text-muted-foreground animate-pulse">Searching people and records…</p>}
          {nothing && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Nothing found for <span className="font-medium text-foreground">{`"${query.trim()}"`}</span>
            </p>
          )}
          {query.trim().length === 1 && !nothing && (
            <p className="px-4 py-2 text-xs text-muted-foreground">Keep typing to search residents and staff</p>
          )}
        </div>

        <div className="hidden sm:flex items-center justify-end gap-3 px-4 py-2 border-t text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1"><kbd className="rounded border bg-muted px-1 py-0.5">↑↓</kbd> move</span>
          <span className="flex items-center gap-1"><kbd className="rounded border bg-muted px-1 py-0.5"><CornerDownLeft className="w-2.5 h-2.5" /></kbd> open</span>
        </div>
      </div>
    </div>
  );
}
