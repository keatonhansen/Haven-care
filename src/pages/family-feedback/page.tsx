import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { Authenticated, AuthLoading } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { Star, ThumbsUp, CheckCircle2 } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`w-4 h-4 ${star <= rating ? "fill-yellow-400 text-yellow-700" : "text-muted-foreground"}`}
        />
      ))}
    </div>
  );
}

type Feedback = {
  _id: Id<"family_feedback">;
  _creationTime: number;
  leadId: Id<"leads">;
  residentName: string;
  submitterName: string;
  rating: number;
  comment?: string;
  reviewedAt?: string;
};

function FeedbackInner() {
  const feedback = useQuery(api.familyPortal.listFeedback, {});
  const markReviewed = useMutation(api.familyPortal.markFeedbackReviewed);
  const [filter, setFilter] = useState<"all" | "unreviewed" | "low_rating">("all");

  const handleMarkReviewed = async (id: Id<"family_feedback">) => {
    try {
      await markReviewed({ id });
      toast.success("Marked as reviewed");
    } catch {
      toast.error("Failed to update");
    }
  };

  const filtered = (feedback ?? []).filter((f) => {
    if (filter === "unreviewed") return !f.reviewedAt;
    if (filter === "low_rating") return f.rating <= 3;
    return true;
  });

  const avgRating = feedback && feedback.length > 0
    ? (feedback.reduce((sum, f) => sum + f.rating, 0) / feedback.length).toFixed(1)
    : null;

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ThumbsUp className="w-6 h-6 text-primary" />
            Family Feedback
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Satisfaction survey responses submitted by families through the portal.
          </p>
        </div>
        {avgRating && (
          <Card className="shrink-0">
            <CardContent className="pt-4 pb-4 px-5 flex items-center gap-3">
              <div>
                <p className="text-2xl font-bold">{avgRating}</p>
                <p className="text-xs text-muted-foreground">Avg. rating</p>
              </div>
              <StarRow rating={Math.round(Number(avgRating))} />
            </CardContent>
          </Card>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All feedback</SelectItem>
            <SelectItem value="unreviewed">Unreviewed only</SelectItem>
            <SelectItem value="low_rating">3 stars or lower</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {feedback === undefined ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ThumbsUp /></EmptyMedia>
            <EmptyTitle>No feedback yet</EmptyTitle>
            <EmptyDescription>
              Family satisfaction survey responses will show up here once submitted.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-3">
          {(filtered as Feedback[]).map((f) => (
            <Card key={f._id}>
              <CardContent className="pt-4 pb-4 flex items-start gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-medium text-sm">{f.residentName}</span>
                    <span className="text-xs text-muted-foreground">from {f.submitterName}</span>
                    {f.reviewedAt ? (
                      <Badge variant="secondary" className="text-xs gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Reviewed
                      </Badge>
                    ) : (
                      <Badge className="text-xs">New</Badge>
                    )}
                  </div>
                  <StarRow rating={f.rating} />
                  {f.comment && <p className="text-sm mt-2">{f.comment}</p>}
                  <p className="text-xs text-muted-foreground mt-2">
                    {format(new Date(f._creationTime), "MMM d, yyyy · h:mm a")}
                  </p>
                </div>
                {!f.reviewedAt && (
                  <Button size="sm" variant="secondary" onClick={() => handleMarkReviewed(f._id)} className="shrink-0">
                    Mark Reviewed
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FamilyFeedbackPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-8 space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      </AuthLoading>
      <Authenticated>
        <FeedbackInner />
      </Authenticated>
    </>
  );
}
