import { Link } from "react-router-dom";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { SafetySummary } from "@/convex/residentSafetyLogic.ts";
import { SafetyValue } from "@/components/safety-chips.tsx";
import { CRITICAL_FIELDS, SAFETY_LABELS } from "@/lib/safety-fields.ts";

type Props = {
  leadId: Id<"leads"> | null;
  name: string;
  unit: string | null;
  /** Resident profile section the name opens */
  tab?: string;
  safety?: SafetySummary;
};

/** Resident name (linked to their record), room, and the three facts a responder needs first. */
export default function ResidentHeading({ leadId, name, unit, tab = "overview", safety }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
      {leadId ? (
        <Link
          to={`/residents/${leadId}?tab=${tab}`}
          className="font-semibold text-foreground underline-offset-2 hover:underline cursor-pointer break-words min-w-0"
        >
          {name}
        </Link>
      ) : (
        <span className="font-semibold break-words min-w-0">{name}</span>
      )}
      <span className="text-xs text-muted-foreground shrink-0">{unit ? `Room ${unit}` : leadId ? "No room recorded" : ""}</span>
      {safety && (
        <span className="flex flex-wrap items-center gap-1.5 basis-full sm:basis-auto">
          {CRITICAL_FIELDS.map((field) => (
            <span key={field} data-testid={`row-${field}`} title={SAFETY_LABELS[field]} className="inline-flex min-w-0">
              <span className="sr-only">{SAFETY_LABELS[field]}: </span>
              <SafetyValue field={field} summary={safety} compact named />
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
