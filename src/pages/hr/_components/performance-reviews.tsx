import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import { ClipboardCheck, Plus, Star, CheckCircle2, Clock, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { format, parseISO, addDays, addYears, isPast } from "date-fns";
import { motion } from "motion/react";
import {
  REVIEW_TYPE_LABELS,
  RATING_CATEGORY_LABELS,
} from "@/convex/performanceReviews.ts";

type Review = Doc<"performance_reviews"> & { reviewerName?: string | null };

const RATING_KEYS = Object.keys(RATING_CATEGORY_LABELS) as Array<keyof typeof RATING_CATEGORY_LABELS>;

function StarRating({ value, onChange, readOnly }: { value: number; onChange?: (v: number) => void; readOnly?: boolean }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={readOnly}
          onClick={() => onChange?.(n)}
          className={cn("cursor-pointer", readOnly && "cursor-default")}
        >
          <Star className={cn("w-4 h-4", n <= value ? "fill-amber-400 text-amber-700" : "text-muted-foreground")} />
        </button>
      ))}
    </div>
  );
}

function reviewStatusBadge(status: Review["status"], dueDate: string) {
  if (status === "completed") return <Badge variant="outline" className="text-xs gap-1 bg-green-50 text-green-700 border-green-200"><CheckCircle2 className="w-3 h-3" />Completed</Badge>;
  if (isPast(parseISO(dueDate))) return <Badge variant="outline" className="text-xs gap-1 bg-red-50 text-red-700 border-red-200"><Clock className="w-3 h-3" />Overdue</Badge>;
  return <Badge variant="outline" className="text-xs gap-1 bg-amber-50 text-amber-700 border-amber-200"><Clock className="w-3 h-3" />Scheduled</Badge>;
}

// ─── Schedule Review Dialog ────────────────────────────────────────────────────

function ScheduleReviewDialog({ subjectUserId, hireDate, onClose }: { subjectUserId: Id<"users">; hireDate?: string; onClose: () => void }) {
  const schedule = useMutation(api.performanceReviews.schedule);
  const [reviewType, setReviewType] = useState<Doc<"performance_reviews">["reviewType"]>("annual");
  const suggestedDate = reviewType === "90_day" && hireDate
    ? format(addDays(parseISO(hireDate), 90), "yyyy-MM-dd")
    : hireDate
      ? format(addYears(parseISO(hireDate), 1), "yyyy-MM-dd")
      : format(new Date(), "yyyy-MM-dd");
  const [dueDate, setDueDate] = useState(suggestedDate);
  const [saving, setSaving] = useState(false);

  const handleTypeChange = (v: Doc<"performance_reviews">["reviewType"]) => {
    setReviewType(v);
    if (hireDate) {
      setDueDate(v === "90_day" ? format(addDays(parseISO(hireDate), 90), "yyyy-MM-dd") : format(addYears(parseISO(hireDate), 1), "yyyy-MM-dd"));
    }
  };

  const handleSubmit = async () => {
    if (!dueDate) { toast.error("Due date is required"); return; }
    setSaving(true);
    try {
      await schedule({ subjectUserId, reviewType, dueDate });
      toast.success("Review scheduled");
      onClose();
    } catch { toast.error("Failed to schedule review"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Schedule Performance Review</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Review Type</Label>
            <Select value={reviewType} onValueChange={(v) => handleTypeChange(v as Doc<"performance_reviews">["reviewType"])}>
              <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(REVIEW_TYPE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Due Date</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-9 text-sm" />
          </div>
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={handleSubmit} disabled={saving}>{saving ? "Scheduling…" : "Schedule Review"}</Button>
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Complete Review Dialog ────────────────────────────────────────────────────

function CompleteReviewDialog({ review, onClose }: { review: Review; onClose: () => void }) {
  const complete = useMutation(api.performanceReviews.complete);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [overallRating, setOverallRating] = useState(0);
  const [strengths, setStrengths] = useState("");
  const [areasForGrowth, setAreasForGrowth] = useState("");
  const [goals, setGoals] = useState("");
  const [comments, setComments] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (overallRating === 0) { toast.error("Overall rating is required"); return; }
    setSaving(true);
    try {
      await complete({
        id: review._id,
        ...ratings,
        overallRating,
        strengths: strengths || undefined,
        areasForGrowth: areasForGrowth || undefined,
        goals: goals || undefined,
        comments: comments || undefined,
      });
      toast.success("Review completed");
      onClose();
    } catch { toast.error("Failed to complete review"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Complete {REVIEW_TYPE_LABELS[review.reviewType]}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2.5">
            {RATING_KEYS.map((key) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <span className="text-sm">{RATING_CATEGORY_LABELS[key]}</span>
                <StarRating value={ratings[key] ?? 0} onChange={(v) => setRatings((p) => ({ ...p, [key]: v }))} />
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 border-t pt-2.5">
              <span className="text-sm font-semibold">Overall Rating *</span>
              <StarRating value={overallRating} onChange={setOverallRating} />
            </div>
          </div>
          <div>
            <Label className="text-xs">Strengths</Label>
            <Textarea value={strengths} onChange={(e) => setStrengths(e.target.value)} rows={2} placeholder="What is this employee doing well?" className="text-sm" />
          </div>
          <div>
            <Label className="text-xs">Areas for Growth</Label>
            <Textarea value={areasForGrowth} onChange={(e) => setAreasForGrowth(e.target.value)} rows={2} placeholder="What could be improved?" className="text-sm" />
          </div>
          <div>
            <Label className="text-xs">Goals for Next Period</Label>
            <Textarea value={goals} onChange={(e) => setGoals(e.target.value)} rows={2} placeholder="Goals to work towards…" className="text-sm" />
          </div>
          <div>
            <Label className="text-xs">Additional Comments</Label>
            <Textarea value={comments} onChange={(e) => setComments(e.target.value)} rows={2} className="text-sm" />
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleSubmit} disabled={saving}>{saving ? "Saving…" : "Complete Review"}</Button>
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Read-only Review Detail ───────────────────────────────────────────────────

function ReviewDetailCard({ review }: { review: Review }) {
  return (
    <div className="rounded-xl border px-4 py-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm">{REVIEW_TYPE_LABELS[review.reviewType]}</span>
          {reviewStatusBadge(review.status, review.dueDate)}
        </div>
        <span className="text-xs text-muted-foreground">
          {review.status === "completed" && review.completedDate
            ? `Completed ${format(parseISO(review.completedDate), "MMM d, yyyy")}`
            : `Due ${format(parseISO(review.dueDate), "MMM d, yyyy")}`}
        </span>
      </div>

      {review.status === "completed" && (
        <div className="space-y-2 pt-1">
          {review.overallRating !== undefined && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Overall Rating</span>
              <StarRating value={review.overallRating} readOnly />
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            {RATING_KEYS.map((key) => {
              const val = review[key as keyof Review] as number | undefined;
              if (val === undefined) return null;
              return (
                <div key={key} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{RATING_CATEGORY_LABELS[key]}</span>
                  <StarRating value={val} readOnly />
                </div>
              );
            })}
          </div>
          {review.strengths && <div><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Strengths</p><p className="text-sm">{review.strengths}</p></div>}
          {review.areasForGrowth && <div><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Areas for Growth</p><p className="text-sm">{review.areasForGrowth}</p></div>}
          {review.goals && <div><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Goals</p><p className="text-sm">{review.goals}</p></div>}
          {review.comments && <div><p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Comments</p><p className="text-sm">{review.comments}</p></div>}
          {review.reviewerName && <p className="text-xs text-muted-foreground">Reviewed by {review.reviewerName}</p>}
        </div>
      )}
    </div>
  );
}

// ─── Admin: Reviews for a specific staff member (used in StaffDetailDialog) ────

export function StaffReviewsPanel({ subjectUserId, hireDate, isAdmin }: { subjectUserId: Id<"users">; hireDate?: string; isAdmin: boolean }) {
  const reviews = useQuery(api.performanceReviews.listForUser, { subjectUserId });
  const removeReview = useMutation(api.performanceReviews.remove);
  const [showSchedule, setShowSchedule] = useState(false);
  const [completingReview, setCompletingReview] = useState<Review | null>(null);

  const loading = reviews === undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">Performance Reviews</h3>
        {isAdmin && <Button size="sm" className="gap-1.5" onClick={() => setShowSchedule(true)}><Plus className="w-3.5 h-3.5" />Schedule Review</Button>}
      </div>

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : (reviews ?? []).length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
            <EmptyTitle>No reviews yet</EmptyTitle>
            <EmptyDescription>{isAdmin ? "Schedule a 90-day or annual review for this employee." : "No performance reviews have been recorded yet."}</EmptyDescription>
          </EmptyHeader>
          {isAdmin && <EmptyContent><Button size="sm" onClick={() => setShowSchedule(true)}><Plus className="w-3.5 h-3.5 mr-1" />Schedule Review</Button></EmptyContent>}
        </Empty>
      ) : (
        <div className="space-y-2">
          {(reviews ?? []).map((r) => (
            <motion.div key={r._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="relative">
              <ReviewDetailCard review={r} />
              {isAdmin && (
                <div className="absolute top-3 right-3 flex items-center gap-1">
                  {r.status === "scheduled" && (
                    <Button size="sm" className="h-7 text-xs" onClick={() => setCompletingReview(r)}>Complete</Button>
                  )}
                  <Button variant="ghost" size="icon" className="w-6 h-6 cursor-pointer" onClick={() => removeReview({ id: r._id }).then(() => toast.success("Review removed"))}>
                    <Trash2 className="w-3 h-3 text-muted-foreground" />
                  </Button>
                </div>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {showSchedule && <ScheduleReviewDialog subjectUserId={subjectUserId} hireDate={hireDate} onClose={() => setShowSchedule(false)} />}
      {completingReview && <CompleteReviewDialog review={completingReview} onClose={() => setCompletingReview(null)} />}
    </div>
  );
}

// ─── Staff self-view: my reviews ───────────────────────────────────────────────

export function MyReviewsPanel() {
  const reviews = useQuery(api.performanceReviews.myReviews, {});
  const acknowledge = useMutation(api.performanceReviews.acknowledge);
  const loading = reviews === undefined;

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-sm">My Performance Reviews</h3>

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : (reviews ?? []).length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
            <EmptyTitle>No reviews yet</EmptyTitle>
            <EmptyDescription>Your performance reviews will appear here once scheduled.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {(reviews ?? []).map((r) => (
            <motion.div key={r._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              <ReviewDetailCard review={r} />
              {r.status === "completed" && !r.employeeAcknowledgedAt && (
                <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => acknowledge({ id: r._id }).then(() => toast.success("Review acknowledged"))}>
                  <CheckCircle2 className="w-3.5 h-3.5" />I've Reviewed This
                </Button>
              )}
              {r.employeeAcknowledgedAt && (
                <p className="text-xs text-muted-foreground">Acknowledged {format(parseISO(r.employeeAcknowledgedAt), "MMM d, yyyy")}</p>
              )}
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Admin: Reviews overview across all staff ──────────────────────────────────

export function AdminReviewsOverviewPanel() {
  const reviews = useQuery(api.performanceReviews.listAll, {});
  const [statusFilter, setStatusFilter] = useState<"all" | "scheduled" | "completed">("scheduled");
  const loading = reviews === undefined;
  const filtered = (reviews ?? []).filter((r) => statusFilter === "all" || r.status === statusFilter);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-semibold text-sm">All Staff Reviews</h3>
        <div className="flex gap-1">
          {(["scheduled", "completed", "all"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors capitalize",
                statusFilter === f ? "bg-primary text-primary-foreground border-transparent" : "hover:bg-accent border-border"
              )}
            >{f}</button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : filtered.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardCheck /></EmptyMedia>
            <EmptyTitle>No {statusFilter === "all" ? "" : statusFilter} reviews</EmptyTitle>
            <EmptyDescription>Schedule reviews from a staff member's profile in Staff Directory.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => (
            <motion.div key={r._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center gap-3 rounded-xl border px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{r.subjectName}</span>
                    {r.subjectRole && <Badge variant="secondary" className="text-xs">{r.subjectRole}</Badge>}
                    <span className="text-xs text-muted-foreground">{REVIEW_TYPE_LABELS[r.reviewType]}</span>
                    {reviewStatusBadge(r.status, r.dueDate)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {r.status === "completed" && r.completedDate
                      ? `Completed ${format(parseISO(r.completedDate), "MMM d, yyyy")}`
                      : `Due ${format(parseISO(r.dueDate), "MMM d, yyyy")}`}
                    {r.overallRating !== undefined && ` · Overall: ${r.overallRating}/5`}
                  </p>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
