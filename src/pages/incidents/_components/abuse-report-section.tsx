import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";
import { APS_PHONE, NO_RETALIATION_NOTICE } from "@/convex/abuseReportLogic.ts";
import { Scale } from "lucide-react";

export type AbuseFields = {
  apsReportNumber: string;
  apsReportedAt: string; // datetime-local value
  apsReporterName: string;
  lawEnforcementAgency: string;
  lawEnforcementReportNumber: string;
};

export const EMPTY_ABUSE: AbuseFields = {
  apsReportNumber: "", apsReportedAt: "", apsReporterName: "", lawEnforcementAgency: "", lawEnforcementReportNumber: "",
};

/** Required report details for suspected abuse, neglect or exploitation (UCA 26B-6-205). */
export default function AbuseReportSection({ value, onChange }: { value: AbuseFields; onChange: (patch: Partial<AbuseFields>) => void }) {
  return (
    <section className="space-y-3 rounded-xl border-2 border-red-600/40 p-4">
      <div>
        <h3 className="text-sm font-semibold">Adult Protective Services report (required)</h3>
        <p className="text-xs text-muted-foreground">Call APS at {APS_PHONE} right away, then record the report here.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="aps-num">APS report # *</Label>
          <Input id="aps-num" value={value.apsReportNumber} onChange={(e) => onChange({ apsReportNumber: e.target.value })} placeholder="2026-118843" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="aps-at">Date / time reported *</Label>
          <Input id="aps-at" type="datetime-local" value={value.apsReportedAt} onChange={(e) => onChange({ apsReportedAt: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="aps-by">Reported by *</Label>
          <Input id="aps-by" value={value.apsReporterName} onChange={(e) => onChange({ apsReporterName: e.target.value })} placeholder="Jane Smith, RN" />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="le-agency">Law enforcement agency</Label>
          <Input id="le-agency" value={value.lawEnforcementAgency} onChange={(e) => onChange({ lawEnforcementAgency: e.target.value })} placeholder="St. George Police Department" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="le-num">Police report #</Label>
          <Input id="le-num" value={value.lawEnforcementReportNumber} onChange={(e) => onChange({ lawEnforcementReportNumber: e.target.value })} placeholder="SG26-04412" />
        </div>
      </div>
      <StatusBanner tone="info" icon={Scale}>
        <span className="font-medium">No retaliation.</span> {NO_RETALIATION_NOTICE}
      </StatusBanner>
    </section>
  );
}
