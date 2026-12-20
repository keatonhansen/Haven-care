import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import type { Incident } from "../page.tsx";
import { INCIDENT_TYPES, INCIDENT_TYPE_LABELS, STATE_REPORTABLE, type IncidentType } from "@/convex/incidentTypes.ts";
import { ShieldAlert } from "lucide-react";
import IncidentClaudePanel from "./incident-claude-panel.tsx";
import AbuseReportSection, { EMPTY_ABUSE, type AbuseFields } from "./abuse-report-section.tsx";
import { abuseReportMissing } from "@/convex/abuseReportLogic.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import { format } from "date-fns";

const TYPE_OPTIONS = INCIDENT_TYPES.map((value) => ({ value, label: INCIDENT_TYPE_LABELS[value] }));

type FormState = {
  leadId: string;
  locationId: string;
  residentName: string;
  incidentType: string;
  severity: string;
  status: string;
  incidentDate: string;
  incidentTime: string;
  location: string;
  description: string;
  immediateAction: string;
  witnesses: string;
  injuryOccurred: boolean;
  injuryDescription: string;
  physicianNotified: boolean;
  familyNotified: boolean;
  followUpRequired: boolean;
  followUpNotes: string;
  significantChange: boolean;
} & AbuseFields;

const DEFAULT_FORM: FormState = {
  leadId: "",
  locationId: "",
  residentName: "",
  incidentType: "fall",
  severity: "moderate",
  status: "open",
  incidentDate: new Date().toISOString().split("T")[0],
  incidentTime: "",
  location: "",
  description: "",
  immediateAction: "",
  witnesses: "",
  injuryOccurred: false,
  injuryDescription: "",
  physicianNotified: false,
  familyNotified: false,
  followUpRequired: false,
  followUpNotes: "",
  significantChange: false,
  ...EMPTY_ABUSE,
};

// datetime-local value <-> ISO
const toLocalInput = (iso?: string) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : "");

function toForm(i: Incident): FormState {
  return {
    leadId: i.leadId ?? "",
    locationId: i.locationId ?? "",
    residentName: i.residentName ?? "",
    incidentType: i.incidentType,
    severity: i.severity,
    status: i.status,
    incidentDate: i.incidentDate,
    incidentTime: i.incidentTime ?? "",
    location: i.location ?? "",
    description: i.description,
    immediateAction: i.immediateAction ?? "",
    witnesses: i.witnesses ?? "",
    injuryOccurred: i.injuryOccurred ?? false,
    injuryDescription: i.injuryDescription ?? "",
    physicianNotified: i.physicianNotified ?? false,
    familyNotified: i.familyNotified ?? false,
    followUpRequired: i.followUpRequired ?? false,
    followUpNotes: i.followUpNotes ?? "",
    significantChange: i.significantChange ?? false,
    apsReportNumber: i.apsReportNumber ?? "",
    apsReportedAt: toLocalInput(i.apsReportedAt),
    apsReporterName: i.apsReporterName ?? "",
    lawEnforcementAgency: i.lawEnforcementAgency ?? "",
    lawEnforcementReportNumber: i.lawEnforcementReportNumber ?? "",
  };
}

export default function IncidentDialog({
  open,
  onClose,
  initial,
  defaultLeadId,
  defaultType,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Incident | null;
  defaultLeadId?: Id<"leads">;
  /** Pre-picked incident type for a new report (e.g. "fall" from the search box) */
  defaultType?: string;
}) {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list) ?? [];
  const isCorporate = currentUser?.role === "corporate";
  const residents = useQuery(api.leads.list, { stage: undefined }) ?? [];
  const create = useMutation(api.incidents.create);
  const update = useMutation(api.incidents.update);
  const remove = useMutation(api.incidents.remove);

  const [form, setForm] = useState<FormState>(
    initial
      ? toForm(initial)
      : { ...DEFAULT_FORM, leadId: defaultLeadId ?? "", incidentType: defaultType ?? DEFAULT_FORM.incidentType },
  );
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const selected = residents.find((r) => r._id === form.leadId);
  const isAbuse = form.incidentType === "abuse_neglect";
  // Once flagged, the change-log entry stays; the box can't be un-ticked
  const changeLocked = !!initial?.significantChangeId;

  function buildArgs() {
    const selectedLead = residents.find((r) => r._id === form.leadId);
    return {
      leadId: (form.leadId || undefined) as Id<"leads"> | undefined,
      locationId: (!form.leadId && form.locationId ? form.locationId : undefined) as Id<"locations"> | undefined,
      residentName: form.residentName || (selectedLead ? `${selectedLead.firstName} ${selectedLead.lastName}` : undefined),
      incidentType: form.incidentType as Incident["incidentType"],
      severity: form.severity as Incident["severity"],
      status: form.status as Incident["status"],
      incidentDate: form.incidentDate,
      incidentTime: form.incidentTime || undefined,
      location: form.location || undefined,
      description: form.description,
      immediateAction: form.immediateAction || undefined,
      witnesses: form.witnesses || undefined,
      injuryOccurred: form.injuryOccurred || undefined,
      injuryDescription: form.injuryDescription || undefined,
      physicianNotified: form.physicianNotified || undefined,
      familyNotified: form.familyNotified || undefined,
      followUpRequired: form.followUpRequired || undefined,
      followUpNotes: form.followUpNotes || undefined,
      significantChange: form.significantChange || undefined,
      ...(isAbuse ? {
        apsReportNumber: form.apsReportNumber.trim() || undefined,
        apsReportedAt: form.apsReportedAt ? new Date(form.apsReportedAt).toISOString() : undefined,
        apsReporterName: form.apsReporterName.trim() || undefined,
        lawEnforcementAgency: form.lawEnforcementAgency.trim() || undefined,
        lawEnforcementReportNumber: form.lawEnforcementReportNumber.trim() || undefined,
      } : {}),
    };
  }

  async function handleSave() {
    if (!form.description.trim()) return toast.error("Description is required");
    if (form.significantChange && !form.leadId) return toast.error("Pick the resident to flag a significant change");
    if (isAbuse) {
      const missing = abuseReportMissing({ ...buildArgs(), incidentType: form.incidentType }, Date.now());
      if (missing.length > 0) return toast.error(`APS report needs: ${missing.join(", ")}`);
    }
    setSaving(true);
    try {
      const args = buildArgs();
      if (initial) {
        await update({ id: initial._id, ...args });
      } else {
        await create(args);
      }
      toast.success(initial ? "Incident updated" : "Incident logged", {
        description: form.significantChange && !changeLocked ? "Significant change logged. Family notice is due within 24 hours." : undefined,
      });
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Failed to save incident"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!initial) return;
    setSaving(true);
    try {
      await remove({ id: initial._id });
      toast.success("Incident deleted");
      onClose();
    } catch {
      toast.error("Failed to delete");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Incident Report" : "New Incident Report"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Resident */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Resident (optional)</Label>
              <Select value={form.leadId || "none"} onValueChange={(v) => set("leadId", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Select resident" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No resident / Facility-wide</SelectItem>
                  {residents.map((r) => (
                    <SelectItem key={r._id} value={r._id}>{r.firstName} {r.lastName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Resident Name Override</Label>
              <Input value={form.residentName} onChange={(e) => set("residentName", e.target.value)} placeholder="Or type name manually" />
            </div>
          </div>

          {isCorporate && !form.leadId && (
            <div className="space-y-1">
              <Label>Location *</Label>
              <Select value={form.locationId || "none"} onValueChange={(v) => set("locationId", v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Select a location...</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Type / Severity / Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label>Incident Type *</Label>
              <Select value={form.incidentType} onValueChange={(v) => set("incidentType", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Severity</Label>
              <Select value={form.severity} onValueChange={(v) => set("severity", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="moderate">Moderate</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Status</Label>
              <Select value={form.status} onValueChange={(v) => set("status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="under_review">Under Review</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {STATE_REPORTABLE[form.incidentType as IncidentType] && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>
                <span className="font-medium">State-reportable incident.</span>{" "}
                {STATE_REPORTABLE[form.incidentType as IncidentType]}
              </span>
            </div>
          )}

          {isAbuse && <AbuseReportSection value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />}

          {/* Date / Time / Location */}
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label>Incident Date *</Label>
              <Input type="date" value={form.incidentDate} onChange={(e) => set("incidentDate", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Time</Label>
              <Input type="time" value={form.incidentTime} onChange={(e) => set("incidentTime", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Location</Label>
              <Input value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="e.g. Room 102, Hallway" />
            </div>
          </div>

          {/* Description */}
          <IncidentClaudePanel
            incidentType={form.incidentType}
            residentName={form.residentName || (selected ? `${selected.firstName} ${selected.lastName}` : undefined)}
            place={form.location || undefined}
            leadId={(form.leadId || undefined) as Id<"leads"> | undefined}
            locationId={(form.locationId || undefined) as Id<"locations"> | undefined}
            onDraft={(d) => setForm((f) => ({
              ...f,
              description: d.description,
              immediateAction: d.immediateAction || f.immediateAction,
              followUpRequired: f.followUpRequired || !!d.followUpNotes,
              followUpNotes: d.followUpNotes || f.followUpNotes,
            }))}
          />
          <div className="space-y-1">
            <Label>Description *</Label>
            <Textarea rows={4} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Describe what happened..." />
          </div>

          <div className="space-y-1">
            <Label>Immediate Action Taken</Label>
            <Textarea rows={2} value={form.immediateAction} onChange={(e) => set("immediateAction", e.target.value)} placeholder="What was done immediately after the incident?" />
          </div>

          <div className="space-y-1">
            <Label>Witnesses</Label>
            <Input value={form.witnesses} onChange={(e) => set("witnesses", e.target.value)} placeholder="Names of witnesses" />
          </div>

          <Separator />

          {/* Checkboxes */}
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["injuryOccurred", "Injury occurred"],
                ["physicianNotified", "Physician notified"],
                ["familyNotified", "Family notified"],
                ["followUpRequired", "Follow-up required"],
              ] as [keyof FormState, string][]
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={form[key] as boolean}
                  onChange={(e) => set(key, e.target.checked as FormState[typeof key])}
                  className="rounded"
                />
                {label}
              </label>
            ))}
          </div>

          <label className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm", changeLocked ? "opacity-80" : "cursor-pointer")}>
            <input type="checkbox" className="mt-0.5 rounded" checked={form.significantChange} disabled={changeLocked}
              onChange={(e) => set("significantChange", e.target.checked)} />
            <span>
              <span className="font-medium">Significant change in condition</span>
              <span className="block text-xs text-muted-foreground">
                {changeLocked
                  ? "Logged on the resident's change log. Record the family notice there."
                  : "Adds it to the resident's change log, starts the 24-hour family notice timer and opens a reassessment task."}
              </span>
            </span>
          </label>

          {form.injuryOccurred && (
            <div className="space-y-1">
              <Label>Injury Description</Label>
              <Textarea rows={2} value={form.injuryDescription} onChange={(e) => set("injuryDescription", e.target.value)} placeholder="Describe the injury..." />
            </div>
          )}

          {form.followUpRequired && (
            <div className="space-y-1">
              <Label>Follow-Up Notes</Label>
              <Textarea rows={2} value={form.followUpNotes} onChange={(e) => set("followUpNotes", e.target.value)} placeholder="Follow-up plan..." />
            </div>
          )}
        </div>

        <DialogFooter className="flex gap-2 justify-between">
          {initial && (
            <Button variant="destructive" size="sm" onClick={handleDelete} disabled={saving}>Delete</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
