import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Handshake, Pencil } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import FeePaidControl from "@/components/placement/fee-paid-control.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const NONE = "none";

/** Which placement agency referred this person, and whether its fee is paid. Hidden from staff without access. */
export default function ReferralAgencyCard({ lead }: { lead: Doc<"leads"> }) {
  const info = useQuery(api.placementAgencies.forLead, { leadId: lead._id });
  const [editing, setEditing] = useState(false);
  if (!info) return null;
  // Nothing to show and nothing they can do
  if (!info.agency && !info.canEdit) return null;

  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-sm"><Handshake className="size-4 text-primary" />Referral agency</CardTitle>
        {info.canEdit && !editing && (
          <Button size="sm" variant="ghost" className="h-7 cursor-pointer" onClick={() => setEditing(true)} aria-label="Change referral agency">
            <Pencil className="size-3.5" />
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {editing ? (
          <AgencyPicker
            leadId={lead._id}
            locationId={lead.locationId}
            current={info.agency?._id ?? null}
            currentName={info.agency?.name ?? null}
            advisor={info.advisor ?? ""}
            onDone={() => setEditing(false)}
          />
        ) : info.agency ? (
          <>
            <Link to="/placement-agencies" className="font-medium hover:text-primary hover:underline cursor-pointer">{info.agency.name}</Link>
            <p className="text-xs text-muted-foreground">
              {info.agency.feeLabel}
              {info.advisor && ` · Advisor ${info.advisor}`}
            </p>
            {info.movedIn ? (
              <FeePaidControl leadId={lead._id} paidOn={info.feePaidOn} owed={info.feeOwed} canEdit={info.canEdit} />
            ) : (
              info.agency.feeLabel !== "No fee" && <p className="text-xs text-muted-foreground">The fee is due once they move in.</p>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">Not referred by an agency.</p>
        )}
      </CardContent>
    </Card>
  );
}

type PickerProps = {
  leadId: Id<"leads">;
  locationId: Id<"locations"> | undefined;
  current: Id<"placement_agencies"> | null;
  currentName: string | null;
  advisor: string;
  onDone: () => void;
};

function AgencyPicker({ leadId, locationId, current, currentName, advisor: startAdvisor, onDone }: PickerProps) {
  const options = useQuery(api.placementAgencies.options, { locationId });
  const link = useMutation(api.placementAgencies.linkLead);
  const [agencyId, setAgencyId] = useState<string>(current ?? NONE);
  const [advisor, setAdvisor] = useState(startAdvisor);
  const [saving, setSaving] = useState(false);
  // An archived agency already on the record stays selectable
  const list = [...(options ?? [])];
  if (current && currentName && !list.some((o) => o._id === current)) list.push({ _id: current, name: `${currentName} (archived)`, feeLabel: "" });

  const save = async () => {
    setSaving(true);
    try {
      await link({ leadId, agencyId: agencyId === NONE ? null : (agencyId as Id<"placement_agencies">), advisor: advisor || undefined });
      toast.success("Referral agency saved");
      onDone();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the referral agency"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <Label className="text-xs">Agency</Label>
        <Select value={agencyId} onValueChange={setAgencyId}>
          <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Not referred by an agency</SelectItem>
            {list.map((o) => <SelectItem key={o._id} value={o._id}>{o.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {options?.length === 0 && <p className="text-[11px] text-muted-foreground">No agencies yet. Add them on the Placement Agencies page.</p>}
      </div>
      {agencyId !== NONE && (
        <div className="space-y-1.5">
          <Label className="text-xs" htmlFor="advisor">Advisor (optional)</Label>
          <Input id="advisor" value={advisor} maxLength={120} onChange={(e) => setAdvisor(e.target.value)} placeholder="Sam Ortiz" />
        </div>
      )}
      {agencyId !== (current ?? NONE) && current && (
        <p className="text-[11px] text-muted-foreground">Changing the agency clears any fee marked paid.</p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" className="cursor-pointer" onClick={onDone}>Cancel</Button>
        <Button size="sm" className="cursor-pointer" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save"}</Button>
      </div>
    </div>
  );
}
