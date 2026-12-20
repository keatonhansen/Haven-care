import { useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { Building2, CheckCircle2, FileUp, Stethoscope } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { ROUTE_LABELS } from "@/lib/physician-orders.ts";
import PortalRefills from "./_components/portal-refills.tsx";

const schema = z.object({
  residentFirstName: z.string().trim().min(1, "Required"),
  residentLastName: z.string().trim().min(1, "Required"),
  residentDob: z.string().optional(),
  medicationName: z.string().trim().min(1, "Required"),
  dose: z.string().trim().min(1, "Required"),
  route: z.enum(["oral", "topical", "injection", "inhaled", "other"]),
  frequency: z.string().trim().min(1, "Required"),
  type: z.enum(["scheduled", "prn"]),
  instructions: z.string().optional(),
  quantity: z.string().optional(),
  refills: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

const DEFAULTS: FormValues = {
  residentFirstName: "", residentLastName: "", residentDob: "",
  medicationName: "", dose: "", route: "oral", frequency: "", type: "scheduled",
  instructions: "", quantity: "", refills: "",
};

const blankToUndefined = (s?: string) => (s && s.trim() ? s.trim() : undefined);

function PortalShell({ children, subtitle }: { children: React.ReactNode; subtitle?: string }) {
  return (
    <div className="min-h-screen bg-background">
      <div className="bg-sidebar border-b px-6 py-4">
        <div className="flex items-center gap-2.5 max-w-2xl mx-auto">
          <div className="w-8 h-8 rounded-lg bg-sidebar-primary flex items-center justify-center">
            <Building2 className="w-4 h-4 text-sidebar-primary-foreground" />
          </div>
          <div>
            <p className="text-sidebar-foreground font-semibold text-sm">The Abbington</p>
            <p className="text-sidebar-foreground/60 text-xs">{subtitle ?? "Physician Order Portal"}</p>
          </div>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8">{children}</div>
    </div>
  );
}

export default function PhysicianPortalPage() {
  const { token = "" } = useParams<{ token: string }>();
  const link = useQuery(api.physicianPortal.getLink, { token });
  const submitOrder = useMutation(api.physicianPortal.submitOrder);
  const generateUploadUrl = useMutation(api.physicianPortal.generateUploadUrl);
  const [file, setFile] = useState<File | null>(null);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [showForm, setShowForm] = useState(true);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: DEFAULTS });
  const medType = form.watch("type");

  if (link === undefined) {
    return (
      <PortalShell>
        <div className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </PortalShell>
    );
  }

  if (link === null) {
    return (
      <PortalShell>
        <div className="text-center space-y-3 py-16">
          <Stethoscope className="w-12 h-12 mx-auto text-muted-foreground/40" />
          <h1 className="text-xl font-bold">Order Link Not Available</h1>
          <p className="text-muted-foreground">This link is invalid or has been turned off. Please contact the community for a new link.</p>
        </div>
      </PortalShell>
    );
  }

  const onSubmit = async (values: FormValues) => {
    try {
      let orderFileStorageId: Id<"_storage"> | undefined;
      if (file) {
        const url = await generateUploadUrl({ token });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new Error("Upload failed");
        orderFileStorageId = ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
      }
      const refills = values.refills ? Number(values.refills) : undefined;
      await submitOrder({
        token,
        residentFirstName: values.residentFirstName.trim(),
        residentLastName: values.residentLastName.trim(),
        residentDob: blankToUndefined(values.residentDob),
        medicationName: values.medicationName.trim(),
        dose: values.dose.trim(),
        route: values.route,
        frequency: values.frequency.trim(),
        type: values.type,
        instructions: blankToUndefined(values.instructions),
        quantity: blankToUndefined(values.quantity),
        refills: refills !== undefined && Number.isFinite(refills) ? refills : undefined,
        orderFileStorageId,
        orderFileName: file?.name,
      });
      form.reset(DEFAULTS);
      setFile(null);
      setSubmittedCount((c) => c + 1);
      setShowForm(false);
    } catch (err) {
      const msg = err instanceof ConvexError ? (err.data as { message: string }).message : "Could not send the order. Please try again.";
      toast.error(msg);
    }
  };

  if (!showForm) {
    return (
      <PortalShell>
        <div className="text-center space-y-4 py-12 max-w-sm mx-auto">
          <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-950 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 text-green-700 dark:text-green-400" />
          </div>
          <h1 className="text-2xl font-bold">Order Sent</h1>
          <p className="text-muted-foreground">
            The pharmacy team has received your order and will match it to the resident. {submittedCount > 1 && `${plural(submittedCount, "order")} sent this session.`}
          </p>
          <Button onClick={() => setShowForm(true)} className="cursor-pointer">Send Another Order</Button>
        </div>
      </PortalShell>
    );
  }

  return (
    <PortalShell>
      <div className="space-y-6">
        <div>
          <p className="text-sm text-muted-foreground">Welcome, {link.physicianName}{link.practiceName ? ` · ${link.practiceName}` : ""}</p>
          <h1 className="text-2xl font-bold mt-1">New Medication Order</h1>
          {link.locationName && <p className="text-sm text-muted-foreground mt-1">For residents of The Abbington {link.locationName}</p>}
        </div>

        <PortalRefills token={token} />

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <section className="bg-card border rounded-xl p-5 space-y-4">
              <h2 className="font-semibold">Resident</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <FormField control={form.control} name="residentFirstName" render={({ field }) => (
                  <FormItem><FormLabel>First name *</FormLabel><FormControl><Input placeholder="Margaret" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="residentLastName" render={({ field }) => (
                  <FormItem><FormLabel>Last name *</FormLabel><FormControl><Input placeholder="Smith" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="residentDob" render={({ field }) => (
                  <FormItem><FormLabel>Date of birth</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
            </section>

            <section className="bg-card border rounded-xl p-5 space-y-4">
              <h2 className="font-semibold">Medication</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField control={form.control} name="medicationName" render={({ field }) => (
                  <FormItem><FormLabel>Medication *</FormLabel><FormControl><Input placeholder="Lisinopril" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="dose" render={({ field }) => (
                  <FormItem><FormLabel>Dose *</FormLabel><FormControl><Input placeholder="10 mg" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="route" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Route</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl><SelectTrigger className="w-full"><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        {Object.entries(ROUTE_LABELS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="type" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Schedule</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl><SelectTrigger className="w-full"><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="scheduled">Scheduled</SelectItem>
                        <SelectItem value="prn">As needed (PRN)</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="frequency" render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Frequency *</FormLabel>
                    <FormControl><Input placeholder={medType === "prn" ? "Every 6 hours as needed for pain" : "Once daily in the morning"} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="quantity" render={({ field }) => (
                  <FormItem><FormLabel>Quantity</FormLabel><FormControl><Input placeholder="30 tablets" {...field} /></FormControl></FormItem>
                )} />
                <FormField control={form.control} name="refills" render={({ field }) => (
                  <FormItem><FormLabel>Refills</FormLabel><FormControl><Input type="number" min={0} placeholder="3" {...field} /></FormControl></FormItem>
                )} />
                <FormField control={form.control} name="instructions" render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Instructions</FormLabel>
                    <FormControl><Textarea rows={3} placeholder="Take with food. Hold if systolic BP below 100." {...field} /></FormControl>
                  </FormItem>
                )} />
              </div>
            </section>

            <section className="bg-card border rounded-xl p-5 space-y-3">
              <h2 className="font-semibold">Signed order (optional)</h2>
              <label className="flex items-center gap-3 border-2 border-dashed rounded-lg p-4 cursor-pointer hover:bg-muted/50 transition-colors">
                <FileUp className="w-5 h-5 text-muted-foreground shrink-0" />
                <span className="text-sm text-muted-foreground truncate">{file ? file.name : "Upload a PDF or photo of the signed order"}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    if (f && f.size > 10 * 1024 * 1024) { toast.error("File must be under 10 MB"); return; }
                    setFile(f);
                  }}
                />
              </label>
            </section>

            <Button type="submit" size="lg" className="w-full cursor-pointer" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Sending..." : "Send Order to Pharmacy"}
            </Button>
            <p className="text-xs text-center text-muted-foreground">
              By sending, you confirm this order is authorized by {link.physicianName}.
            </p>
          </form>
        </Form>
      </div>
    </PortalShell>
  );
}
