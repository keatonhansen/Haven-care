import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS, REASON_LABELS, VISIT_REASONS } from "@/convex/visitorLogLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/** "other" means they're here for someone or something other than a resident. */
const OTHER = "other_person";

const schema = z.object({
  visitorName: z.string().trim().min(1, "Enter the visitor's name").max(LIMITS.name),
  phone: z.string().trim().max(LIMITS.phone),
  reason: z.enum(VISIT_REASONS),
  leadId: z.string().min(1, "Choose who they're visiting"),
  visitingName: z.string().trim().max(LIMITS.visiting),
  notes: z.string().trim().max(LIMITS.notes),
}).refine((v) => v.leadId !== OTHER || v.visitingName.length > 0, { path: ["visitingName"], message: "Say who they're here to see" });
type Values = z.infer<typeof schema>;

/** Front desk signs a visitor in. */
export default function SignInDialog({ locationId, onClose }: { locationId: Id<"locations">; onClose: () => void }) {
  const residents = useQuery(api.visitorLog.residentOptions, { locationId });
  const signIn = useMutation(api.visitorLog.signIn);
  const [busy, setBusy] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { visitorName: "", phone: "", reason: "family", leadId: "", visitingName: "", notes: "" },
  });
  const leadId = form.watch("leadId");

  const onSubmit = async (v: Values) => {
    setBusy(true);
    try {
      await signIn({
        locationId,
        visitorName: v.visitorName,
        phone: v.phone || undefined,
        reason: v.reason,
        leadId: v.leadId === OTHER ? undefined : (v.leadId as Id<"leads">),
        visitingName: v.leadId === OTHER ? v.visitingName : undefined,
        notes: v.notes || undefined,
      });
      toast.success(`${v.visitorName} signed in`);
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign in the visitor"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sign in a visitor</DialogTitle>
          <DialogDescription>They'll show on the in-the-building list until they sign out.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="visitorName" render={({ field }) => (
                <FormItem>
                  <FormLabel>Visitor name</FormLabel>
                  <FormControl><Input placeholder="Susan Miller" autoFocus {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem>
                  <FormLabel>Phone <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                  <FormControl><Input type="tel" placeholder="(801) 555-0142" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="leadId" render={({ field }) => (
              <FormItem>
                <FormLabel>Visiting</FormLabel>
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
                    <SelectItem value={OTHER}>Someone else (staff, a meeting, a tour)</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            {leadId === OTHER && (
              <FormField control={form.control} name="visitingName" render={({ field }) => (
                <FormItem>
                  <FormLabel>Here to see</FormLabel>
                  <FormControl><Input placeholder="Maintenance, Executive Director" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            )}

            <FormField control={form.control} name="reason" render={({ field }) => (
              <FormItem>
                <FormLabel>Reason</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>
                    {VISIT_REASONS.map((r) => <SelectItem key={r} value={r}>{REASON_LABELS[r]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormItem>
            )} />

            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem>
                <FormLabel>Notes <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Textarea rows={2} placeholder="Bringing lunch, staying through dinner" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}Sign in</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
