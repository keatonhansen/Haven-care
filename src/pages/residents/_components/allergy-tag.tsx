import { allergyStatus, listAllergies } from "@/convex/allergyLogic.ts";
import { STATUS_ICONS, STATUS_TONES } from "@/lib/status-tones.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { cn } from "@/lib/utils.ts";
import { CircleHelp, ShieldCheck } from "lucide-react";

/** One line per resident: their real allergies, an NKDA tag, or a prompt to record them. */
export default function AllergyTag({ allergies, className }: { allergies: string | undefined; className?: string }) {
  const status = allergyStatus(allergies);
  if (status === "allergies") {
    const Icon = STATUS_ICONS.critical;
    return (
      <span className={cn("flex items-start gap-1 text-xs font-semibold leading-tight", STATUS_TONES.critical.text, className)}>
        <Icon className="w-3 h-3 mt-0.5 shrink-0" aria-hidden />
        <span className="sr-only">Allergies: </span>
        {listAllergies(allergies).join(", ")}
      </span>
    );
  }
  if (status === "nkda") {
    return (
      <StatusBadge tone="success" icon={ShieldCheck} className={className}>
        NKDA
      </StatusBadge>
    );
  }
  return (
    <StatusBadge tone="warning" icon={CircleHelp} className={className}>
      Allergies not recorded
    </StatusBadge>
  );
}
