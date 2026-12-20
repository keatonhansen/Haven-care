import { useState } from "react";
import { ChevronDown, ChevronUp, Home, ShieldAlert } from "lucide-react";
import type { SafetySummary } from "@/convex/residentSafetyLogic.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { cn } from "@/lib/utils.ts";
import { SafetyValue } from "@/components/safety-chips.tsx";
import { CRITICAL_FIELDS, OTHER_FIELDS, SAFETY_LABELS, safetyDetail, type SafetyKey } from "../_lib/profile-labels.ts";

type Props = {
  name: string;
  /** What the resident likes to be called, shown next to the legal name */
  preferredName?: string | null;
  room: string | null;
  photo: React.ReactNode;
  /** Back button and anything else on the left */
  leading?: React.ReactNode;
  /** Badges next to the name (stage, waitlist, lost) */
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  /** undefined while loading, null when the safety facts can't be read */
  summary: SafetySummary | null | undefined;
};

function Fact({ field, summary }: { field: SafetyKey; summary: SafetySummary }) {
  const detail = safetyDetail(field, summary);
  return (
    <div className="min-w-0 space-y-1" data-testid={`fact-${field}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{SAFETY_LABELS[field]}</dt>
      <dd className="flex min-w-0 flex-col gap-0.5">
        <SafetyValue field={field} summary={summary} />
        {detail && <span className="truncate text-[11px] text-muted-foreground" title={detail}>{detail}</span>}
      </dd>
    </div>
  );
}

/**
 * Pinned to the top of the resident page on every tab. Desktop shows all six safety facts;
 * phones show one strip with the critical three and a toggle for the rest.
 */
export default function SafetyHeader({ name, preferredName, room, photo, leading, badges, actions, summary }: Props) {
  const [showAll, setShowAll] = useState(false);
  return (
    <header
      aria-label={`Safety summary for ${name}`}
      className="sticky top-0 z-20 border-b bg-card/95 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-card/90"
    >
      <div className="mx-auto max-w-6xl px-3 py-2 sm:px-6 sm:py-3">
        <div className="flex items-center gap-2 sm:gap-4">
          {leading}
          {photo}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="truncate text-lg font-bold leading-tight sm:text-2xl">{name}</h1>
              {preferredName && <span className="text-sm text-muted-foreground">goes by “{preferredName}”</span>}
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <Home className="size-3.5" aria-hidden />
                {room ? `Room ${room}` : <span className="font-medium text-amber-900">No room recorded</span>}
              </span>
              <span className="hidden items-center gap-1.5 sm:flex">{badges}</span>
            </div>
            {/* Phone strip: the critical three on one or two lines */}
            <div className="mt-1 flex flex-wrap items-center gap-1 md:hidden" data-testid="safety-strip">
              {summary === undefined ? (
                <Skeleton className="h-5 w-48" />
              ) : summary === null ? null : (
                CRITICAL_FIELDS.map((f) => (
                  <span key={f} className="min-w-0 max-w-full">
                    <span className="sr-only">{SAFETY_LABELS[f]}: </span>
                    <SafetyValue field={f} summary={summary} compact />
                  </span>
                ))
              )}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>

        {summary === undefined ? (
          <div className="mt-3 hidden grid-cols-6 gap-4 md:grid">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}
          </div>
        ) : summary === null ? (
          <p className="mt-2 hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
            <ShieldAlert className="size-3.5" aria-hidden /> Safety details aren't available for your account.
          </p>
        ) : (
          <>
            <dl className="mt-3 hidden grid-cols-3 gap-x-4 gap-y-3 md:grid xl:grid-cols-6">
              {[...CRITICAL_FIELDS, ...OTHER_FIELDS].map((f) => <Fact key={f} field={f} summary={summary} />)}
            </dl>
            <div className="md:hidden">
              {showAll && (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-2">
                  {OTHER_FIELDS.map((f) => <Fact key={f} field={f} summary={summary} />)}
                </dl>
              )}
              <button
                type="button"
                onClick={() => setShowAll((s) => !s)}
                aria-expanded={showAll}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-center justify-center gap-1 text-xs font-semibold text-primary",
                  showAll && "border-t",
                )}
              >
                {showAll ? <>Hide diet, mobility &amp; evacuation <ChevronUp className="size-3.5" /></> : <>Diet, mobility &amp; evacuation <ChevronDown className="size-3.5" /></>}
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
