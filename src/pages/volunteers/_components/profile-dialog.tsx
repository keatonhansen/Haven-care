import { useMutation } from "convex/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { INTERESTS, INTEREST_LABELS } from "@/convex/volunteersLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const schema = z.object({
  name: z.string().trim().min(1, "Enter the volunteer's name").max(100),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address").max(120)]),
  phone: z.string().trim().max(30),
  interests: z.array(z.string()),
  availability: z.string().max(500, "500 characters max"),
  emergencyContact: z.string().max(500, "500 characters max"),
  notes: z.string().max(500, "500 characters max"),
});
type Values = z.infer<typeof schema>;

type Props =
  | { mode: "add"; locationId: Id<"locations">; onClose: () => void; onCreated?: (id: Id<"volunteers">) => void }
  | { mode: "edit"; volunteer: Doc<"volunteers">; onClose: () => void };

/** Add a volunteer by hand, or edit an existing profile. */
export default function ProfileDialog(props: Props) {
  const create = useMutation(api.volunteers.create);
  const update = useMutation(api.volunteers.update);
  const v = props.mode === "edit" ? props.volunteer : null;
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: v?.name ?? "", email: v?.email ?? "", phone: v?.phone ?? "", interests: v?.interests ?? [],
      availability: v?.availability ?? "", emergencyContact: v?.emergencyContact ?? "", notes: v?.notes ?? "",
    },
  });

  const onSubmit = async (values: Values) => {
    try {
      if (props.mode === "add") {
        const id = await create({ locationId: props.locationId, ...values });
        toast.success("Volunteer added");
        props.onCreated?.(id);
      } else {
        await update({ id: props.volunteer._id, ...values });
        toast.success("Profile saved");
      }
      props.onClose();
    } catch (e) {
      toast.error(errorText(e, "Couldn't save the volunteer"));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{v ? `Edit ${v.name}` : "Add volunteer"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="Jane Smith" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="jane@gmail.com" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem><FormLabel>Phone</FormLabel><FormControl><Input type="tel" placeholder="(435) 555-0123" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            <FormField control={form.control} name="interests" render={({ field }) => (
              <FormItem>
                <FormLabel>Interests</FormLabel>
                <div className="flex flex-wrap gap-1.5">
                  {INTERESTS.map((i) => {
                    const on = field.value.includes(i);
                    return (
                      <button key={i} type="button" aria-pressed={on}
                        onClick={() => field.onChange(on ? field.value.filter((x) => x !== i) : [...field.value, i])}
                        className={cn("rounded-full border px-2.5 py-1 text-xs cursor-pointer transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary/60")}
                      >{INTEREST_LABELS[i]}</button>
                    );
                  })}
                </div>
              </FormItem>
            )} />
            <FormField control={form.control} name="availability" render={({ field }) => (
              <FormItem><FormLabel>Availability</FormLabel><FormControl><Input placeholder="Tuesday afternoons" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="emergencyContact" render={({ field }) => (
              <FormItem><FormLabel>Emergency contact</FormLabel><FormControl><Input placeholder="John Smith (husband) 435-555-0199" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem><FormLabel>Notes</FormLabel><FormControl><Textarea rows={3} placeholder="Retired teacher, great with memory care residents" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={props.onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={form.formState.isSubmitting} className="cursor-pointer">{form.formState.isSubmitting && <Spinner />}Save</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
