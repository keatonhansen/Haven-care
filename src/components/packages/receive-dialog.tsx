import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CARRIERS, CARRIER_LABELS, KIND_LABELS, LIMITS, PACKAGE_KINDS } from "@/convex/packageLogLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const schema = z.object({
  leadId: z.string().min(1, "Choose the resident"),
  kind: z.enum(PACKAGE_KINDS),
  carrier: z.enum(CARRIERS),
  pieces: z.number().int("Whole numbers only").min(1, "At least 1").max(LIMITS.maxPieces),
  description: z.string().trim().max(LIMITS.description),
  trackingNumber: z.string().trim().max(LIMITS.tracking),
  storedAt: z.string().trim().max(LIMITS.storedAt),
  notifyFamily: z.boolean(),
});
type Values = z.infer<typeof schema>;

/** Front desk logs a package or mail that just arrived for a resident. */
export default function ReceiveDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const residents = useQuery(api.visitorLog.residentOptions, { locationId });
  const receive = useMutation(api.packageLog.receive);
  const [busy, setBusy] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { leadId: "", kind: "package", carrier: "usps", pieces: 1, description: "", trackingNumber: "", storedAt: "", notifyFamily: true },
  });

  // "Save and log another" keeps the dialog open for a stack of deliveries.
  const save = async (v: Values, again: boolean) => {
    setBusy(true);
    try {
      await receive({
        locationId,
        leadId: v.leadId as Id<"leads">,
        kind: v.kind,
        carrier: v.carrier,
        pieces: v.pieces,
        description: v.description || undefined,
        trackingNumber: v.trackingNumber || undefined,
        storedAt: v.storedAt || undefined,
        notifyFamily: v.notifyFamily,
      });
      const who = residents?.find((r) => r._id === v.leadId)?.name ?? "resident";
      toast.success(`Logged for ${who}`);
      if (again) {
        form.reset({ ...v, leadId: "", description: "", trackingNumber: "", pieces: 1 });
        setBusy(false);
      } else {
        onClose();
      }
    } catch (err) {
      toast.error(errorText(err, "Couldn't log the item"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log a package or mail</DialogTitle>
          <DialogDescription>It stays on the waiting list until it's handed off.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((v) => save(v, false))} className="space-y-4">
            <FormField control={form.control} name="leadId" render={({ field }) => (
              <FormItem>
                <FormLabel>For</FormLabel>
                <Select value={field.value || undefined} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full cursor-pointer">
                      <SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {residents?.map((r) => (
                      <SelectItem key={r._id} value={r._id}>{r.name}{r.unitNumber ? ` · Apt ${r.unitNumber}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <div className="grid gap-3 grid-cols-2 sm:grid-cols-[1fr_1fr_5rem]">
              <FormField control={form.control} name="kind" render={({ field }) => (
                <FormItem>
                  <FormLabel>Type</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{PACKAGE_KINDS.map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}</SelectContent>
                  </Select>
                </FormItem>
              )} />
              <FormField control={form.control} name="carrier" render={({ field }) => (
                <FormItem>
                  <FormLabel>Carrier</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{CARRIERS.map((c) => <SelectItem key={c} value={c}>{CARRIER_LABELS[c]}</SelectItem>)}</SelectContent>
                  </Select>
                </FormItem>
              )} />
              <FormField control={form.control} name="pieces" render={({ field }) => (
                <FormItem className="col-span-2 sm:col-span-1">
                  <FormLabel>Pieces</FormLabel>
                  <FormControl>
                    <Input type="number" min={1} max={LIMITS.maxPieces} inputMode="numeric" value={Number.isNaN(field.value) ? "" : field.value} onChange={(e) => field.onChange(e.target.valueAsNumber)} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem>
                <FormLabel>Description <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Input placeholder="Small box from Walgreens, keep upright" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="trackingNumber" render={({ field }) => (
                <FormItem>
                  <FormLabel>Tracking number <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                  <FormControl><Input placeholder="1Z999AA10123456784" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="storedAt" render={({ field }) => (
                <FormItem>
                  <FormLabel>Stored at <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                  <FormControl><Input placeholder="Shelf B, mail room fridge" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="notifyFamily" render={({ field }) => (
              <FormItem className="flex items-start justify-between gap-4 rounded-lg border p-3">
                <div className="space-y-0.5">
                  <FormLabel>Post a note to the family portal</FormLabel>
                  <FormDescription>Lets family know something arrived. Tracking numbers and storage spots are not shared.</FormDescription>
                </div>
                <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} className="cursor-pointer" /></FormControl>
              </FormItem>
            )} />

            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={form.handleSubmit((v) => save(v, true))} className="cursor-pointer">Save and log another</Button>
              <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}Save</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
