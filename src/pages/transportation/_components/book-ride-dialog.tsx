import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { PURPOSE_LABELS } from "../_lib/rides.ts";

const NO_DRIVER = "none";

const schema = z
  .object({
    leadId: z.string().min(1, "Choose a resident"),
    date: z.string().min(1, "Required"),
    pickup: z.string().min(1, "Required"),
    returnAt: z.string().optional(),
    destination: z.string().trim().min(1, "Required"),
    destinationAddress: z.string().optional(),
    purpose: z.enum(["medical", "outing", "errand", "other"]),
    escortNeeded: z.boolean(),
    wheelchairVan: z.boolean(),
    driverId: z.string(),
    notes: z.string().optional(),
  })
  .refine((v) => !v.returnAt || v.returnAt > v.pickup, {
    message: "Must be after pickup",
    path: ["returnAt"],
  });
type FormValues = z.infer<typeof schema>;

const blankToUndefined = (s?: string) => (s && s.trim() ? s.trim() : undefined);
const toIso = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString();

type Props = { open: boolean; onClose: () => void; defaultDate: string };

export default function BookRideDialog({ open, onClose, defaultDate }: Props) {
  const createRide = useMutation(api.rides.create);
  // Only fetch residents and drivers while the dialog is open
  const residents = useQuery(api.leads.list, open ? { stage: "moved_in" } : "skip");
  const drivers = useQuery(api.rides.listDrivers, open ? {} : "skip");

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      leadId: "", date: defaultDate, pickup: "09:00", returnAt: "", destination: "", destinationAddress: "",
      purpose: "medical", escortNeeded: false, wheelchairVan: false, driverId: NO_DRIVER, notes: "",
    },
  });

  const onSubmit = async (v: FormValues) => {
    try {
      await createRide({
        leadId: v.leadId as Id<"leads">,
        pickupTime: toIso(v.date, v.pickup),
        returnTime: v.returnAt ? toIso(v.date, v.returnAt) : undefined,
        destination: v.destination.trim(),
        destinationAddress: blankToUndefined(v.destinationAddress),
        purpose: v.purpose,
        escortNeeded: v.escortNeeded,
        wheelchairVan: v.wheelchairVan,
        driverId: v.driverId === NO_DRIVER ? undefined : (v.driverId as Id<"users">),
        notes: blankToUndefined(v.notes),
      });
      toast.success(`Ride booked for ${format(new Date(`${v.date}T${v.pickup}`), "EEE, MMM d 'at' h:mm a")}`);
      form.reset();
      onClose();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't book the ride");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Book a ride</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="leadId" render={({ field }) => (
              <FormItem>
                <FormLabel>Resident</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="w-full h-11">
                      <SelectValue placeholder={residents === undefined ? "Loading residents..." : "Choose a resident"} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {(residents ?? []).map((r) => (
                      <SelectItem key={r._id} value={r._id}>
                        {r.firstName} {r.lastName}{r.unitNumber ? ` · Apt ${r.unitNumber}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <div className="grid grid-cols-3 gap-3">
              <FormField control={form.control} name="date" render={({ field }) => (
                <FormItem><FormLabel>Date</FormLabel><FormControl><Input type="date" className="h-11" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="pickup" render={({ field }) => (
                <FormItem><FormLabel>Pickup</FormLabel><FormControl><Input type="time" className="h-11" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="returnAt" render={({ field }) => (
                <FormItem><FormLabel>Return</FormLabel><FormControl><Input type="time" className="h-11" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField control={form.control} name="destination" render={({ field }) => (
                <FormItem><FormLabel>Destination</FormLabel><FormControl><Input placeholder="Dr. Patel, cardiology" className="h-11" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="purpose" render={({ field }) => (
                <FormItem>
                  <FormLabel>Purpose</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full h-11"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {Object.entries(PURPOSE_LABELS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="destinationAddress" render={({ field }) => (
              <FormItem><FormLabel>Address</FormLabel><FormControl><Input placeholder="400 E 600 S, St. George" className="h-11" {...field} /></FormControl></FormItem>
            )} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(["escortNeeded", "wheelchairVan"] as const).map((name) => (
                <FormField key={name} control={form.control} name={name} render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border px-3 h-12">
                    <FormLabel className="cursor-pointer">{name === "escortNeeded" ? "Escort needed" : "Wheelchair van"}</FormLabel>
                    <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} className="cursor-pointer" /></FormControl>
                  </FormItem>
                )} />
              ))}
            </div>

            <FormField control={form.control} name="driverId" render={({ field }) => (
              <FormItem>
                <FormLabel>Driver</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl><SelectTrigger className="w-full h-11"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value={NO_DRIVER}>Assign later</SelectItem>
                    {(drivers ?? []).map((d) => <SelectItem key={d._id} value={d._id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormItem>
            )} />

            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem><FormLabel>Notes for the driver</FormLabel><FormControl><Textarea rows={2} placeholder="Bring her walker; check in at the front desk" {...field} /></FormControl></FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={form.formState.isSubmitting} className="cursor-pointer">
                {form.formState.isSubmitting ? "Booking..." : "Book ride"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
