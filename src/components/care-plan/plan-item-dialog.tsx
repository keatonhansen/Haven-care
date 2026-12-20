import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import {
  CARE_TYPES, PLAN_LIMITS, SHIFT_CHOICES, choiceForShifts, shiftsForChoice, type CareType, type Shift, type ShiftChoice,
} from "@/convex/careChartingLogic.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import { ASSIST_LABELS, CARE_TYPE_LABELS, SHIFT_CHOICE_LABELS, shiftSummary } from "@/lib/care-labels.ts";

type Assist = NonNullable<Doc<"care_tasks">["assistLevel"]>;
const NO_ASSIST = "none";
// Older items can run on a mix like Day + Evening; "keep" leaves that mix untouched
const KEEP = "keep";

const schema = z.object({
  type: z.enum(CARE_TYPES),
  label: z.string().trim().min(1, "Describe what caregivers do").max(PLAN_LIMITS.intervention),
  goal: z.string().trim().max(PLAN_LIMITS.goal),
  frequency: z.string().trim().max(PLAN_LIMITS.frequency),
  shift: z.enum([...SHIFT_CHOICES, KEEP]),
  assistLevel: z.string(),
  instructions: z.string().trim().max(PLAN_LIMITS.instructions),
});
type Values = z.infer<typeof schema>;

function defaults(item: Doc<"care_tasks"> | null): Values {
  return {
    type: item?.type ?? "other",
    label: item?.label ?? "",
    goal: item?.goal ?? "",
    frequency: item?.frequency ?? "",
    shift: item ? choiceForShifts(item.shifts) ?? KEEP : "day",
    assistLevel: item?.assistLevel ?? NO_ASSIST,
    instructions: item?.instructions ?? "",
  };
}

type Props = { open: boolean; onClose: () => void; leadId: Id<"leads">; item: Doc<"care_tasks"> | null };

/** Add or edit one line of a resident's shift care plan. */
export default function PlanItemDialog({ open, onClose, leadId, item }: Props) {
  const add = useMutation(api.careCharting.addTask);
  const update = useMutation(api.careCharting.updateTask);
  const [busy, setBusy] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(item) });
  const shift = form.watch("shift");

  const onSubmit = async (v: Values) => {
    const shifts: Shift[] = v.shift === KEEP && item ? item.shifts : shiftsForChoice(v.shift === KEEP ? "any" : v.shift);
    const fields = {
      type: v.type as CareType,
      label: v.label,
      goal: v.goal || undefined,
      frequency: v.frequency || undefined,
      instructions: v.instructions || undefined,
      assistLevel: v.assistLevel === NO_ASSIST ? undefined : (v.assistLevel as Assist),
      shifts,
    };
    setBusy(true);
    try {
      if (item) await update({ id: item._id, ...fields });
      else await add({ leadId, ...fields });
      toast.success(item ? "Care plan item updated" : "Added to the care plan");
      onClose();
    } catch (err) {
      toast.error(err instanceof ConvexError ? (err.data as { message: string }).message : "Couldn't save the care plan item");
    } finally {
      setBusy(false);
    }
  };

  const choices: Array<ShiftChoice | typeof KEEP> = item && !choiceForShifts(item.shifts) ? [...SHIFT_CHOICES, KEEP] : [...SHIFT_CHOICES];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item ? "Edit care plan item" : "Add care plan item"}</DialogTitle>
          <DialogDescription>Caregivers chart this on the shift you choose.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField control={form.control} name="type" render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {CARE_TYPES.map((t) => <SelectItem key={t} value={t}>{CARE_TYPE_LABELS[t]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="assistLevel" render={({ field }) => (
                <FormItem>
                  <FormLabel>Assist level</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value={NO_ASSIST}>Not set</SelectItem>
                      {Object.entries(ASSIST_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FormItem>
              )} />
            </div>

            <FormField control={form.control} name="label" render={({ field }) => (
              <FormItem>
                <FormLabel>Intervention</FormLabel>
                <FormControl><Input placeholder="Assist with shower, check skin for redness" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="goal" render={({ field }) => (
              <FormItem>
                <FormLabel>Goal <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Input placeholder="Skin stays intact, no new pressure areas" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="shift" render={({ field }) => (
              <FormItem>
                <FormLabel>Shift</FormLabel>
                <div className="flex flex-wrap gap-1.5">
                  {choices.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => field.onChange(c)}
                      className={cn(
                        "rounded-md border px-3 h-9 text-sm cursor-pointer transition-colors",
                        shift === c ? "border-primary bg-primary text-primary-foreground font-medium" : "hover:bg-muted",
                      )}
                    >
                      {c === KEEP && item ? shiftSummary(item.shifts) : SHIFT_CHOICE_LABELS[c as ShiftChoice]}
                    </button>
                  ))}
                </div>
              </FormItem>
            )} />

            <FormField control={form.control} name="frequency" render={({ field }) => (
              <FormItem>
                <FormLabel>Frequency <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Input placeholder="Every shift, twice weekly, as needed" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="instructions" render={({ field }) => (
              <FormItem>
                <FormLabel>Instructions <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Textarea rows={2} placeholder="Use shower chair. Prefers evening showers." {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={busy} className="cursor-pointer">
                {busy && <Spinner className="mr-1.5" />}{item ? "Save changes" : "Add to plan"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
