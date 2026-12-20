import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Camera, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CATEGORIES, CATEGORY_LABELS, LIMITS } from "@/convex/belongingsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { parseValue, uploadFile, valueInput, type BelongingItem } from "./belongings-lib.ts";

const schema = z.object({
  item: z.string().trim().min(1, "Name the item").max(LIMITS.item),
  description: z.string().trim().max(LIMITS.description),
  category: z.enum(CATEGORIES),
  quantity: z.coerce.number().int("Whole numbers only").min(1, "At least 1").max(LIMITS.quantity),
  value: z.string().refine((s) => parseValue(s) !== null, "Enter a dollar amount like 250 or 49.99"),
  addedOn: z.string().min(1, "Pick a date"),
});
type Values = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

type Props = { leadId: Id<"leads">; item?: BelongingItem; onClose: () => void };

/** Add a new belonging or edit an existing one, with an optional photo. */
export default function ItemDialog({ leadId, item, onClose }: Props) {
  const add = useMutation(api.belongings.add);
  const update = useMutation(api.belongings.update);
  const uploadUrl = useMutation(api.belongings.generateUploadUrl);
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const photoPreview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  const preview = photoPreview ?? (removePhoto ? null : item?.photoUrl ?? null);

  const form = useForm<Values, unknown, Parsed>({
    resolver: zodResolver(schema),
    defaultValues: {
      item: item?.item ?? "",
      description: item?.description ?? "",
      category: item?.category ?? "clothing",
      quantity: item?.quantity ?? 1,
      value: valueInput(item?.valueCents),
      addedOn: item?.addedOn ?? todayLocal(),
    },
  });

  const onSubmit = async (v: Parsed) => {
    setBusy(true);
    try {
      const photoId = photo ? await uploadFile(uploadUrl, photo) : undefined;
      const fields = {
        item: v.item, description: v.description || undefined, category: v.category,
        quantity: v.quantity, valueCents: parseValue(v.value) ?? undefined,
      };
      if (item) {
        await update({ id: item._id, ...fields, photoStorageId: photoId ?? (removePhoto ? null : undefined) });
        toast.success("Item updated");
      } else {
        await add({ leadId, ...fields, addedOn: v.addedOn, photoStorageId: photoId });
        toast.success(`${v.item} added`);
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the item"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item ? "Edit item" : "Add a belonging"}</DialogTitle>
          <DialogDescription>Describe it well enough that anyone could pick it out of the room.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="item" render={({ field }) => (
              <FormItem>
                <FormLabel>Item</FormLabel>
                <FormControl><Input placeholder="Gold wedding band" autoFocus {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem>
                <FormLabel>Description <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                <FormControl><Textarea rows={2} placeholder="14k, engraved 'R & J 1962' inside, worn on left hand" {...field} /></FormControl>
                <FormMessage />
              </FormItem>
            )} />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="category" render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl><SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FormItem>
              )} />
              <FormField control={form.control} name="quantity" render={({ field }) => (
                <FormItem>
                  <FormLabel>Quantity</FormLabel>
                  <FormControl>
                    <Input type="number" min={1} max={LIMITS.quantity} inputMode="numeric" {...field} value={String(field.value ?? "")} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="value" render={({ field }) => (
                <FormItem>
                  <FormLabel>Estimated value <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                  <FormControl><Input inputMode="decimal" placeholder="$250" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              {!item && (
                <FormField control={form.control} name="addedOn" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Date added</FormLabel>
                    <FormControl><Input type="date" max={todayLocal()} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">Photo <span className="text-muted-foreground font-normal">(optional)</span></p>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); setRemovePhoto(false); }}
              />
              {preview ? (
                <div className="relative w-32">
                  <img src={preview} alt="Item" className="w-32 h-32 object-cover rounded-lg border" />
                  <Button
                    type="button" size="icon" variant="secondary" aria-label="Remove photo"
                    onClick={() => { setPhoto(null); setRemovePhoto(true); if (fileRef.current) fileRef.current.value = ""; }}
                    className="absolute -top-2 -right-2 h-7 w-7 rounded-full cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()} className="cursor-pointer">
                  <Camera className="w-4 h-4" />Take or choose a photo
                </Button>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} className="cursor-pointer">Cancel</Button>
              <Button type="submit" disabled={busy} className="cursor-pointer">{busy && <Spinner />}{item ? "Save" : "Add item"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
