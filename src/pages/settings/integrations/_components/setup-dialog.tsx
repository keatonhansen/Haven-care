import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { API_ACCESS, LIMITS } from "@/convex/integrationsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { SystemRow } from "../_lib/types.ts";

const ACCESS_LABELS: Record<(typeof API_ACCESS)[number], string> = {
  unknown: "Not sure yet",
  yes: "Yes, other software can connect",
  no: "No, use spreadsheets, fax or email",
};

const schema = z
  .object({
    vendorName: z.string().trim().max(LIMITS.vendorName),
    contactName: z.string().trim().max(LIMITS.contactName),
    contactEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email").max(LIMITS.contactEmail)]),
    apiAccess: z.enum(API_ACCESS),
    baaSigned: z.boolean(),
    notes: z.string().trim().max(LIMITS.notes),
  })
  .refine((v) => v.vendorName.length > 0 || (v.apiAccess === "unknown" && !v.baaSigned), {
    path: ["vendorName"],
    message: "Enter the software name first",
  });
type Values = z.infer<typeof schema>;

type Props = { system: SystemRow; locationId: Id<"locations">; onClose: () => void };

/** Record which software a community uses and how far setup has got. */
export default function SetupDialog({ system, locationId, onClose }: Props) {
  const save = useMutation(api.integrations.save);
  const [busy, setBusy] = useState(false);
  const s = system.state;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      vendorName: s?.vendorName ?? "",
      contactName: s?.contactName ?? "",
      contactEmail: s?.contactEmail ?? "",
      apiAccess: s?.apiAccess ?? "unknown",
      baaSigned: s?.baaSigned ?? false,
      notes: s?.notes ?? "",
    },
  });

  const onSubmit = async (v: Values) => {
    setBusy(true);
    try {
      await save({
        locationId,
        system: system.key,
        details: {
          vendorName: v.vendorName || undefined,
          contactName: v.contactName || undefined,
          contactEmail: v.contactEmail || undefined,
          apiAccess: v.apiAccess,
          baaSigned: v.baaSigned,
          notes: v.notes || undefined,
        },
      });
      toast.success(`${system.label} saved`);
      onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{system.label} software</DialogTitle>
          <DialogDescription>{system.description}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="vendorName" render={({ field }) => (
              <FormItem>
                <FormLabel>Software name</FormLabel>
                <FormControl><Input placeholder={system.examples.split(",")[0]} {...field} /></FormControl>
                <FormDescription>For example: {system.examples}</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField control={form.control} name="contactName" render={({ field }) => (
                <FormItem>
                  <FormLabel>Their contact</FormLabel>
                  <FormControl><Input placeholder="Jane Smith" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="contactEmail" render={({ field }) => (
                <FormItem>
                  <FormLabel>Contact email</FormLabel>
                  <FormControl><Input type="email" placeholder="support@vendor.com" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>
            <FormField control={form.control} name="apiAccess" render={({ field }) => (
              <FormItem>
                <FormLabel>Can other software connect to it?</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>
                    {API_ACCESS.map((a) => <SelectItem key={a} value={a}>{ACCESS_LABELS[a]}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FormDescription>Ask the vendor if they offer an "API" or a "partner program".</FormDescription>
                <FormMessage />
              </FormItem>
            )} />
            {system.needsBaa && (
              <FormField control={form.control} name="baaSigned" render={({ field }) => (
                <FormItem className="flex items-start gap-3 rounded-lg border p-3">
                  <FormControl>
                    <Checkbox className="mt-0.5 cursor-pointer" checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
                  </FormControl>
                  <div className="space-y-1">
                    <FormLabel className="cursor-pointer">Business associate agreement signed</FormLabel>
                    <FormDescription>A HIPAA contract required before they can share resident health information with you.</FormDescription>
                  </div>
                </FormItem>
              )} />
            )}
            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem>
                <FormLabel>Notes</FormLabel>
                <FormControl><Textarea rows={3} placeholder="Account number, who to call, what they said..." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <DialogFooter>
              <Button type="button" variant="ghost" className="cursor-pointer" onClick={onClose}>Cancel</Button>
              <Button type="submit" className="cursor-pointer" disabled={busy}>{busy && <Spinner />} Save</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
