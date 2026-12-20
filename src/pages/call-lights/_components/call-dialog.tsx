import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import {
  CALL_REASONS, CALL_SOURCES, LIMITS, REASON_LABELS, SOURCE_LABELS, durationLabel, validatePastCall, waitSeconds,
} from "@/convex/callLightLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { toLocalInput } from "../_lib/call-light-lib.ts";

/** Picked when the caller is only known by room number. */
const ROOM_ONLY = "room_only";
const NO_REASON = "none";

const schema = z.object({
  leadId: z.string().min(1, "Choose who called"),
  room: z.string().trim().max(20, "Keep the room number short"),
  source: z.enum(CALL_SOURCES),
  calledAt: z.string(),
  answeredAt: z.string(),
  reason: z.string(),
  notes: z.string().trim().max(LIMITS.notes),
}).refine((v) => v.leadId !== ROOM_ONLY || v.room.length > 0, { path: ["room"], message: "Enter the room number" });
type Values = z.infer<typeof schema>;

type Props = { locationId: Id<"locations">; past: boolean; onClose: () => void };

/** Start timing a call that just came in, or enter a past call with both times. */
export default function CallDialog({ locationId, past, onClose }: Props) {
  const residents = useQuery(api.visitorLog.residentOptions, { locationId });
  const start = useMutation(api.callLights.start);
  const logPast = useMutation(api.callLights.logPast);
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      leadId: "", room: "", source: "room", reason: NO_REASON, notes: "",
      calledAt: toLocalInput(now - 10 * 60_000), answeredAt: toLocalInput(now - 5 * 60_000),
    },
  });
  const leadId = form.watch("leadId");
  const [calledAt, answeredAt] = form.watch(["calledAt", "answeredAt"]);
  const preview = past && calledAt && answeredAt && !validatePastCall(calledAt, answeredAt, Date.now())
    ? durationLabel(waitSeconds(new Date(calledAt).toISOString(), new Date(answeredAt).toISOString()))
    : null;

  const onSubmit = async (v: Values) => {
    const who = {
      locationId,
      leadId: v.leadId === ROOM_ONLY ? undefined : (v.leadId as Id<"leads">),
      room: v.room || undefined,
      source: v.source,
    };
    if (past) {
      const problem = validatePastCall(v.calledAt, v.answeredAt, Date.now());
      if (problem) {
        form.setError("answeredAt", { message: problem });
        return;
      }
    }
    setBusy(true);
    try {
      if (past) {
        await logPast({
          ...who,
          calledAt: new Date(v.calledAt).toISOString(),
          answeredAt: new Date(v.answeredAt).toISOString(),
          reason: v.reason === NO_REASON ? undefined : (v.reason as (typeof CALL_REASONS)[number]),
          notes: v.notes || undefined,
        });
        toast.success("Past call saved");
      } else {
        await start(who);
        toast.success("Call started, the timer is running");
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the call"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{past ? "Enter a past call" : "Call light on"}</DialogTitle>
          <DialogDescription>
            {past ? "Copy a call from the nurse call printout or one that wasn't timed live." : "The timer starts now and stops when someone taps Answered."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="leadId" render={({ field }) => (
              <FormItem>
                <FormLabel>Who called</FormLabel>
                <Select value={field.value || undefined} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full cursor-pointer">
                      <SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value={ROOM_ONLY}>Only know the room number</SelectItem>
                    {residents?.map((r) => (
                      <SelectItem key={r._id} value={r._id}>{r.name}{r.unitNumber ? ` · Apt ${r.unitNumber}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="room" render={({ field }) => (
                <FormItem>
                  <FormLabel>Room {leadId !== ROOM_ONLY && <span className="text-muted-foreground font-normal">(optional)</span>}</FormLabel>
                  <FormControl><Input placeholder="214" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="source" render={({ field }) => (
                <FormItem>
                  <FormLabel>Where it came from</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{CALL_SOURCES.map((s) => <SelectItem key={s} value={s}>{SOURCE_LABELS[s]}</SelectItem>)}</SelectContent>
                  </Select>
                </FormItem>
              )} />
            </div>

            {past && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField control={form.control} name="calledAt" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Light came on</FormLabel>
                      <FormControl><Input type="datetime-local" max={toLocalInput(now)} {...field} /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="answeredAt" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Staff reached them</FormLabel>
                      <FormControl><Input type="datetime-local" max={toLocalInput(now)} {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                {preview && <p className="text-sm text-muted-foreground">Response time: <span className="font-medium text-foreground tabular-nums">{preview}</span></p>}
                <FormField control={form.control} name="reason" render={({ field }) => (
                  <FormItem>
                    <FormLabel>What they needed <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value={NO_REASON}>Not recorded</SelectItem>
                        {CALL_REASONS.map((r) => <SelectItem key={r} value={r}>{REASON_LABELS[r]}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                    <FormControl><Textarea rows={2} placeholder="Two calls at once on the east hall" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </>
            )}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}{past ? "Save call" : "Start timer"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
