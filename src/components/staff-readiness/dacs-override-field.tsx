import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";
import { OVERRIDE_REASON_MAX } from "@/convex/staffReadinessLogic.ts";

/**
 * Shown when the picked employee isn't DACS-cleared. Admins can enter a Supervised Onboarding
 * Override reason; everyone else just sees that the assignment is blocked.
 */
export default function DacsOverrideField({ name, statusLabel, canOverride, value, onChange, id }: {
  name: string; statusLabel: string; canOverride: boolean; value: string; onChange: (v: string) => void; id: string;
}) {
  return (
    <div className="space-y-2">
      <StatusBanner tone="critical">
        <span className="font-semibold">{name}: {statusLabel}.</span> Solo work is blocked until DACS is Cleared (UCA 26B-2-120).
        {!canOverride && " Ask an administrator to approve a supervised onboarding override."}
      </StatusBanner>
      {canOverride && (
        <div className="space-y-1.5">
          <Label htmlFor={id}>Supervised Onboarding Override reason</Label>
          <Textarea id={id} rows={2} value={value} maxLength={OVERRIDE_REASON_MAX} onChange={(e) => onChange(e.target.value)}
            placeholder="Shadowing Maria Lopez (CNA) on every resident contact until DACS clears" />
          <p className="text-xs text-muted-foreground">Saved to the audit log as a high-priority entry.</p>
        </div>
      )}
    </div>
  );
}
