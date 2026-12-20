import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { ThumbsDown, ThumbsUp, Minus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { RATINGS, RATING_LABEL, type Rating } from "@/convex/vendorReviewLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { localToday } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { RATING_ACTIVE } from "../_lib/ratings.ts";

const ICONS: Record<Rating, typeof ThumbsUp> = { good: ThumbsUp, fair: Minus, poor: ThumbsDown };

type Props = {
  vendor: Doc<"vendors">;
  locationId: Id<"locations"> | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function ReviewDialog({ vendor, locationId, open, onOpenChange }: Props) {
  const add = useMutation(api.vendorReviews.add);
  const [visitDate, setVisitDate] = useState(localToday);
  const [rating, setRating] = useState<Rating | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setVisitDate(localToday());
    setRating(null);
    setNotes("");
  };

  const save = async () => {
    if (!rating) return toast.error("Pick Good, Fair or Poor");
    if (rating === "poor" && !notes.trim()) return toast.error("Add a note about what went wrong");
    if (visitDate > localToday()) return toast.error("The visit date can't be in the future");
    setSaving(true);
    try {
      await add({ vendorId: vendor._id, locationId, visitDate, rating, notes: notes.trim() || undefined });
      toast.success("Rating saved");
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof e.data?.message === "string" ? e.data.message : "Couldn't save the rating");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Rate a visit</DialogTitle>
          <DialogDescription>How did {vendor.name} do?</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="visit-date">Visit date</Label>
            <Input id="visit-date" type="date" value={visitDate} max={localToday()} onChange={(e) => setVisitDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Rating</Label>
            <div className="grid grid-cols-3 gap-2">
              {RATINGS.map((r) => {
                const Icon = ICONS[r];
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRating(r)}
                    aria-pressed={rating === r}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-xl border py-3 text-sm font-medium transition-colors cursor-pointer",
                      rating === r ? RATING_ACTIVE[r] : "bg-background hover:bg-muted",
                    )}
                  >
                    <Icon className="w-5 h-5" />
                    {RATING_LABEL[r]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="review-notes">Notes{rating === "poor" ? " (required)" : ""}</Label>
            <Textarea
              id="review-notes"
              rows={3}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={rating === "poor" ? "Arrived 3 hours late, left the leak unfixed" : "On time, cleaned up after the job"}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save rating"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
