import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { AlertTriangle } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  DISCHARGE_REASONS, DISCHARGE_REASON_LABELS, NOTICE_DAYS, SHORT_NOTICE_LABELS, SHORT_NOTICE_REASONS, addNoticeDays, daysBetween,
  isFacilityInitiated, type DischargeReason, type ShortNoticeReason,
} from "@/convex/dischargeLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";

type Props = {
  leadId: Id<"leads">;
  defaultDeliveredTo: string;
  defaultOmbudsman: string;
  onClose: () => void;
};

export default function NoticeDialog({ leadId, defaultDeliveredTo, defaultOmbudsman, onClose }: Props) {
  const create = useMutation(api.dischargeNotices.create);
  const [reason, setReason] = useState<DischargeReason>("needs_not_met");
  const [reasonDetails, setDetails] = useState("");
  const [noticeDate, setNoticeDate] = useState(todayLocal());
  const [effectiveDate, setEffective] = useState(addNoticeDays(todayLocal()));
  const [shortNotice, setShortNotice] = useState<ShortNoticeReason | "none">("none");
  const [destination, setDestination] = useState("");
  const [deliveryMethod, setDelivery] = useState<"hand" | "certified_mail">("hand");
  const [deliveredTo, setDeliveredTo] = useState(defaultDeliveredTo);
  const [mailNumber, setMailNumber] = useState("");
  const [ombudsman, setOmbudsman] = useState(defaultOmbudsman);
  const [busy, setBusy] = useState(false);

  const days = daysBetween(noticeDate, effectiveDate);
  const facility = isFacilityInitiated(reason);
  const isShort = facility && days < NOTICE_DAYS;

  const save = async () => {
    setBusy(true);
    try {
      await create({
        leadId, reason, reasonDetails, noticeDate, effectiveDate, destination, deliveryMethod, deliveredTo, ombudsmanContact: ombudsman,
        shortNoticeReason: isShort && shortNotice !== "none" ? shortNotice : undefined,
        certifiedMailNumber: deliveryMethod === "certified_mail" ? mailNumber : undefined,
      });
      toast.success("Notice recorded. Print it and send the ombudsman a copy today.");
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Could not record the notice"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Transfer or discharge notice</DialogTitle>
          <DialogDescription>Written notice at least {NOTICE_DAYS} days before the move, delivered by hand or certified mail (R432-270-11).</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Reason</Label>
            <Select value={reason} onValueChange={(v) => setReason(v as DischargeReason)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{DISCHARGE_REASONS.map((r) => <SelectItem key={r} value={r}>{DISCHARGE_REASON_LABELS[r]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rd">Explain in plain words</Label>
            <Textarea id="rd" rows={3} value={reasonDetails} onChange={(e) => setDetails(e.target.value)} placeholder="e.g. Mom now needs two-person transfers and overnight nursing care that we are not licensed to provide." />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="nd">Notice delivered on</Label><Input id="nd" type="date" value={noticeDate} onChange={(e) => setNoticeDate(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="ed">Move date</Label><Input id="ed" type="date" min={noticeDate} value={effectiveDate} onChange={(e) => setEffective(e.target.value)} /></div>
          </div>
          <p className="text-xs text-muted-foreground">{Number.isFinite(days) ? `${plural(days, "day")} notice` : ""}</p>
          {isShort && (
            <div className="rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-300"><AlertTriangle className="w-4 h-4" />Less than {NOTICE_DAYS} days notice</p>
              <Select value={shortNotice} onValueChange={(v) => setShortNotice(v as ShortNoticeReason | "none")}>
                <SelectTrigger><SelectValue placeholder="Why is shorter notice allowed?" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Pick the reason shorter notice is allowed</SelectItem>
                  {SHORT_NOTICE_REASONS.map((r) => <SelectItem key={r} value={r}>{SHORT_NOTICE_LABELS[r]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1"><Label htmlFor="dest">Destination, if known</Label><Input id="dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Red Rock Skilled Nursing, 123 Main St" /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Delivered by</Label>
              <Select value={deliveryMethod} onValueChange={(v) => setDelivery(v as "hand" | "certified_mail")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hand">Hand delivery</SelectItem>
                  <SelectItem value="certified_mail">Certified mail</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {deliveryMethod === "certified_mail" && (
              <div className="space-y-1"><Label htmlFor="cm">Tracking number</Label><Input id="cm" value={mailNumber} onChange={(e) => setMailNumber(e.target.value)} placeholder="9407 1000 0000 0000 0000 00" /></div>
            )}
          </div>
          <div className="space-y-1"><Label htmlFor="to">Delivered to (resident and responsible person)</Label><Input id="to" value={deliveredTo} onChange={(e) => setDeliveredTo(e.target.value)} placeholder="Jane Smith and John Smith (son, POA)" /></div>
          {facility && (
            <div className="space-y-1">
              <Label htmlFor="omb">Ombudsman contact printed on the notice</Label>
              <Textarea id="omb" rows={3} value={ombudsman} onChange={(e) => setOmbudsman(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">You can swap in your county&apos;s local ombudsman. Add disability or mental health advocacy contacts when they apply.</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
          <Button onClick={save} disabled={busy} className="cursor-pointer">{busy && <Spinner />}Record notice</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
