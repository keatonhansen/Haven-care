import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { toast } from "sonner";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Stage = Doc<"leads">["stage"];

const STAGE_OPTIONS: { value: Stage; label: string }[] = [
  { value: "inquiry", label: "Inquiry" },
  { value: "tour", label: "Tour" },
  { value: "application", label: "Application" },
  { value: "approved", label: "Approved" },
  { value: "moved_in", label: "Moved In" },
];

const SOURCE_OPTIONS = [
  { value: "website", label: "Website" },
  { value: "referral", label: "Referral" },
  { value: "walk_in", label: "Walk-In" },
  { value: "phone", label: "Phone Call" },
  { value: "social_media", label: "Social Media" },
  { value: "hospital", label: "Hospital / Discharge Planner" },
  { value: "other", label: "Other" },
];

interface Props {
  open: boolean;
  onClose: () => void;
  defaultStage: Stage;
}

export default function AddLeadDialog({ open, onClose, defaultStage }: Props) {
  const createLead = useMutation(api.leads.create);
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const campaigns = useQuery(api.campaigns.list, {});
  const isCorporate = currentUser?.role === "corporate";
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    dateOfBirth: "",
    address: "",
    poaName: "",
    poaPhone: "",
    poaEmail: "",
    poaRelationship: "",
    stage: defaultStage,
    source: "" as string,
    campaignId: "" as string,
    careLevel: "",
    unitNumber: "",
    notes: "",
    locationId: "" as string,
    nextFollowUpDate: "",
    agencyId: "" as string,
    agencyAdvisor: "",
  });
  // Agencies for the community the lead will belong to (empty when the person can't link referrals)
  const agencies = useQuery(
    api.placementAgencies.options,
    open && (!isCorporate || form.locationId) ? { locationId: (form.locationId || undefined) as Doc<"locations">["_id"] | undefined } : "skip",
  );

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const handleSubmit = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      toast.error("First and last name are required");
      return;
    }
    if (isCorporate && !form.locationId) {
      toast.error("Please select a location");
      return;
    }
    setLoading(true);
    try {
      await createLead({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone || undefined,
        email: form.email || undefined,
        dateOfBirth: form.dateOfBirth || undefined,
        address: form.address || undefined,
        poaName: form.poaName || undefined,
        poaPhone: form.poaPhone || undefined,
        poaEmail: form.poaEmail || undefined,
        poaRelationship: form.poaRelationship || undefined,
        stage: form.stage,
        source: (form.source as Doc<"leads">["source"]) || undefined,
        campaignId: form.campaignId ? (form.campaignId as Doc<"campaigns">["_id"]) : undefined,
        careLevel: form.careLevel || undefined,
        unitNumber: form.unitNumber || undefined,
        notes: form.notes || undefined,
        locationId: isCorporate ? (form.locationId as Doc<"locations">["_id"]) : undefined,
        nextFollowUpDate: form.nextFollowUpDate || undefined,
        agencyId: form.source === "referral" && form.agencyId ? (form.agencyId as Doc<"placement_agencies">["_id"]) : undefined,
        agencyAdvisor: form.source === "referral" && form.agencyId ? form.agencyAdvisor || undefined : undefined,
      });
      toast.success("Lead added successfully");
      onClose();
      setForm({
        firstName: "", lastName: "", phone: "", email: "", dateOfBirth: "",
        address: "", poaName: "", poaPhone: "", poaEmail: "", poaRelationship: "",
        stage: defaultStage, source: "", campaignId: "", careLevel: "", unitNumber: "", notes: "",
        locationId: "", nextFollowUpDate: "", agencyId: "", agencyAdvisor: "",
      });
    } catch (e) {
      toast.error(errorText(e, "Failed to add lead"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Lead</DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Prospect Info */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Prospect Information</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>First Name *</Label>
                <Input placeholder="Jane" value={form.firstName} onChange={(e) => set("firstName", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Last Name *</Label>
                <Input placeholder="Smith" value={form.lastName} onChange={(e) => set("lastName", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input placeholder="(555) 555-5555" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input placeholder="jane@example.com" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Date of Birth</Label>
                <Input type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Care Level</Label>
                <Input placeholder="e.g. Memory Care, Assisted Living" value={form.careLevel} onChange={(e) => set("careLevel", e.target.value)} />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Address</Label>
                <Input placeholder="123 Main St, City, State" value={form.address} onChange={(e) => set("address", e.target.value)} />
              </div>
            </div>
          </div>

          {/* POA Info */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Power of Attorney / Emergency Contact</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>POA Name</Label>
                <Input placeholder="John Smith" value={form.poaName} onChange={(e) => set("poaName", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Relationship</Label>
                <Input placeholder="Son, Daughter, Spouse..." value={form.poaRelationship} onChange={(e) => set("poaRelationship", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>POA Phone</Label>
                <Input placeholder="(555) 555-5555" value={form.poaPhone} onChange={(e) => set("poaPhone", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>POA Email</Label>
                <Input placeholder="john@example.com" type="email" value={form.poaEmail} onChange={(e) => set("poaEmail", e.target.value)} />
              </div>
            </div>
          </div>

          {/* Pipeline */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Pipeline</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Stage</Label>
                <Select value={form.stage} onValueChange={(v) => set("stage", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STAGE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Lead Source</Label>
                <Select value={form.source} onValueChange={(v) => set("source", v)}>
                  <SelectTrigger><SelectValue placeholder="Select source" /></SelectTrigger>
                  <SelectContent>
                    {SOURCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Unit Number</Label>
                <Input placeholder="101" value={form.unitNumber} onChange={(e) => set("unitNumber", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Marketing Campaign</Label>
                <Select value={form.campaignId || "none"} onValueChange={(v) => set("campaignId", v === "none" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— None —</SelectItem>
                    {campaigns?.map((c) => (
                      <SelectItem key={c._id} value={c._id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Next Follow-Up</Label>
                <Input type="date" value={form.nextFollowUpDate} onChange={(e) => set("nextFollowUpDate", e.target.value)} />
              </div>
              {isCorporate && (
                <div className="space-y-1.5">
                  <Label>Location *</Label>
                  <Select value={form.locationId} onValueChange={(v) => setForm((f) => ({ ...f, locationId: v, agencyId: "" }))}>
                    <SelectTrigger><SelectValue placeholder="Select location" /></SelectTrigger>
                    <SelectContent>
                      {locations?.map((loc) => (
                        <SelectItem key={loc._id} value={loc._id}>{loc.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {form.source === "referral" && !!agencies?.length && (
                <>
                  <div className="space-y-1.5">
                    <Label>Placement Agency</Label>
                    <Select value={form.agencyId || "none"} onValueChange={(v) => set("agencyId", v === "none" ? "" : v)}>
                      <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not an agency</SelectItem>
                        {agencies.map((a) => <SelectItem key={a._id} value={a._id}>{a.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {form.agencyId && (
                    <div className="space-y-1.5">
                      <Label>Agency Advisor</Label>
                      <Input placeholder="Sam Ortiz" maxLength={120} value={form.agencyAdvisor} onChange={(e) => set("agencyAdvisor", e.target.value)} />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea placeholder="Any additional notes about this prospect..." value={form.notes} onChange={(e) => set("notes", e.target.value)} rows={3} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={loading}>{loading ? "Adding..." : "Add Lead"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
