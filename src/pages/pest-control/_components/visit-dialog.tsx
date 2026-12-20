import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ACTIVITY_LABEL, ACTIVITY_LEVELS, PESTS, PEST_AREAS, validateVisit } from "@/convex/pestControlLogic.ts";
import type { ActivityLevel } from "@/convex/pestControlLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import ChipPicker from "./chip-picker.tsx";
import { ACTIVITY_STYLE, localToday } from "../_lib/pest.ts";

type Props = { locationId: Id<"locations">; providers: Doc<"pest_providers">[]; onClose: () => void };

const STAFF = "staff";

export default function VisitDialog({ locationId, providers, onClose }: Props) {
  const log = useMutation(api.pestControl.logVisit);
  const [serviceDate, setServiceDate] = useState(localToday);
  const [providerId, setProviderId] = useState<string>(providers[0]?._id ?? STAFF);
  const [areas, setAreas] = useState<string[]>([]);
  const [pests, setPests] = useState<string[]>([]);
  const [activity, setActivity] = useState<ActivityLevel>("none");
  const [findings, setFindings] = useState("");
  const [treatment, setTreatment] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [busy, setBusy] = useState(false);
  const shownPests = activity === "none" ? [] : pests;
  const error = validateVisit({ serviceDate, areas, pests: shownPests, activity, findings, treatment, followUp }, localToday());

  const submit = async () => {
    setBusy(true);
    try {
      const provider = providers.find((p) => p._id === providerId);
      await log({
        locationId, serviceDate, providerId: provider?._id, areas, pests: shownPests, activity,
        findings: findings.trim() || undefined, treatment: treatment.trim() || undefined, followUp: followUp.trim() || undefined,
      });
      toast.success("Visit logged");
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the visit"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log a pest control visit</DialogTitle>
          <DialogDescription>Record each service or inspection. It also updates the PM Schedule.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pv-date">Service date</Label>
              <Input id="pv-date" type="date" value={serviceDate} max={localToday()} onChange={(e) => setServiceDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Provider</Label>
              <Select value={providerId} onValueChange={setProviderId}>
                <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {providers.map((p) => <SelectItem key={p._id} value={p._id}>{p.company ? `${p.company} (${p.name})` : p.name}</SelectItem>)}
                  <SelectItem value={STAFF}>Staff inspection</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Areas treated or inspected</Label>
            <ChipPicker label="Areas" options={PEST_AREAS} value={areas} onChange={setAreas} />
          </div>
          <div className="space-y-1.5">
            <Label>Activity found</Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {ACTIVITY_LEVELS.map((a) => (
                <button key={a} type="button" aria-pressed={activity === a} onClick={() => setActivity(a)}
                  className={cn("rounded-lg border px-2 py-1.5 text-xs font-medium cursor-pointer transition-colors",
                    activity === a ? cn(ACTIVITY_STYLE[a], "border-transparent ring-2 ring-primary") : "bg-background hover:bg-muted")}>
                  {ACTIVITY_LABEL[a]}
                </button>
              ))}
            </div>
          </div>
          {activity !== "none" && (
            <div className="space-y-1.5">
              <Label>Pests found</Label>
              <ChipPicker label="Pests" options={PESTS} value={pests} onChange={setPests} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pv-find">Findings (optional)</Label>
            <Textarea id="pv-find" value={findings} onChange={(e) => setFindings(e.target.value)} rows={2} maxLength={1000} placeholder="Droppings behind dish machine" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pv-treat">Treatment applied (optional)</Label>
            <Textarea id="pv-treat" value={treatment} onChange={(e) => setTreatment(e.target.value)} rows={2} maxLength={1000} placeholder="Bait stations replaced, perimeter spray" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pv-follow">Follow-up needed (optional)</Label>
            <Input id="pv-follow" value={followUp} onChange={(e) => setFollowUp(e.target.value)} maxLength={1000} placeholder="Seal gap under back door" />
          </div>
          {areas.length > 0 && error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button disabled={!!error || busy} onClick={submit} className="cursor-pointer">{busy && <Spinner />}Log visit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
