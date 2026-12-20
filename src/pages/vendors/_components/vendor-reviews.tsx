import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ChevronDown, MessageSquarePlus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { RATING_LABEL } from "@/convex/vendorReviewLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { displayDate } from "@/lib/day.ts";
import { cn } from "@/lib/utils.ts";
import { RATING_STYLE } from "../_lib/ratings.ts";
import ReviewDialog from "./review-dialog.tsx";

type Props = { vendor: Doc<"vendors">; locationId: Id<"locations"> | undefined };

/** Rating summary, history and the "Rate visit" action shown on each vendor card. */
export default function VendorReviews({ vendor, locationId }: Props) {
  const data = useQuery(api.vendorReviews.forVendor, { vendorId: vendor._id });
  const remove = useMutation(api.vendorReviews.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [rating, setRating] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const handleRemove = async (id: Id<"vendor_reviews">) => {
    const ok = await confirm({ title: "Remove this rating?", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    try {
      await remove({ id });
      toast.success("Rating removed");
    } catch {
      toast.error("Couldn't remove the rating");
    }
  };

  if (data === undefined) return <Skeleton className="mt-3 h-9 w-full" />;
  if (data === null) return null;
  const { summary, reviews } = data;

  return (
    <div className="mt-3 pt-3 border-t space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        {summary.total === 0 ? (
          <span className="text-xs text-muted-foreground flex-1">No visits rated yet</span>
        ) : (
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="flex items-center gap-1.5 flex-1 min-w-0 text-xs cursor-pointer text-left"
          >
            {summary.last && (
              <span className={cn("rounded-md border px-1.5 py-0.5 font-medium", RATING_STYLE[summary.last])}>
                Last: {RATING_LABEL[summary.last]}
              </span>
            )}
            <span className="text-muted-foreground truncate">
              {summary.good} good · {summary.fair} fair · {summary.poor} poor
            </span>
            <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform", showHistory && "rotate-180")} />
          </button>
        )}
        <Button size="sm" variant="secondary" className="h-7 gap-1 text-xs cursor-pointer" onClick={() => setRating(true)} disabled={!vendor.isActive}>
          <MessageSquarePlus className="w-3.5 h-3.5" />Rate visit
        </Button>
      </div>

      {showHistory && reviews.length > 0 && (
        <ul className="space-y-1.5">
          {reviews.map((r) => (
            <li key={r._id} className="rounded-lg bg-muted/50 px-2.5 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className={cn("rounded border px-1.5 py-0.5 font-medium", RATING_STYLE[r.rating])}>{RATING_LABEL[r.rating]}</span>
                <span className="text-muted-foreground flex-1 min-w-0 truncate">{displayDate(r.visitDate)} · {r.reviewedByName}</span>
                {r.canDelete && (
                  <button type="button" aria-label="Remove rating" onClick={() => handleRemove(r._id)} className="text-muted-foreground hover:text-destructive cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {r.notes && <p className="mt-1 text-foreground/80 whitespace-pre-wrap break-words">{r.notes}</p>}
            </li>
          ))}
        </ul>
      )}

      <ReviewDialog vendor={vendor} locationId={locationId} open={rating} onOpenChange={setRating} />
      {ConfirmDialog}
    </div>
  );
}
