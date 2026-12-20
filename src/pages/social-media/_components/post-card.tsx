import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { format, formatDistanceToNow } from "date-fns";
import { Check, Copy, MessageSquareWarning, Pencil, Send, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { friendlySocialError, socialCappedNote, type ReviewState } from "@/convex/socialMediaLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Plan = Doc<"social_media_plans">;

const RUN_LABEL: Record<Plan["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Writing" },
  completed: { tone: "success", label: "Drafted" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

const REVIEW_LABEL: Record<ReviewState, { tone: StatusTone; label: string }> = {
  needs_review: { tone: "info", label: "Needs review" },
  changes_requested: { tone: "warning", label: "Changes requested" },
  approved: { tone: "success", label: "Approved, ready to post" },
  posted: { tone: "success", label: "Posted" },
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data: { message?: unknown } = error.data;
    if (typeof data.message === "string") return data.message;
  }
  return fallback;
}

export default function PostCard({ plan }: { plan: Plan }) {
  const saveFinal = useMutation(api.socialMedia.saveFinal);
  const setReview = useMutation(api.socialMedia.setReview);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(plan.finalPost ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const started = new Date(plan.startedAt);
  const badge = plan.review ? REVIEW_LABEL[plan.review] : RUN_LABEL[plan.status];
  const text = plan.finalPost ?? plan.plan;

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "That didn't save. Try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const move = (review: ReviewState, success: string, withNote?: string) =>
    act(() => setReview({ id: plan._id, review, note: withNote }), success);

  const handleSave = async () => {
    if (await act(() => saveFinal({ id: plan._id, finalPost: draft }), "Post saved.")) setEditing(false);
  };

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Post copied. Paste it into Facebook, Instagram or LinkedIn.");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d, yyyy")}
          <span className="block text-xs font-normal text-muted-foreground">
            {plan.trigger === "scheduled" ? "Daily post" : `Drafted for ${plan.requestedByName ?? "a teammate"}`} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
            {plan.reviewedByName && plan.review !== "needs_review" ? ` · ${REVIEW_LABEL[plan.review ?? "needs_review"].label} by ${plan.reviewedByName}` : ""}
          </span>
        </CardTitle>
        <StatusBadge tone={badge.tone} size="md">{badge.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {plan.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The assistant is writing today's post. It appears here for review when ready.
          </p>
        )}
        {plan.status === "failed" && <p className="text-sm">{friendlySocialError(plan.errorCode)}</p>}
        {plan.status === "capped" && <p className="text-xs text-muted-foreground">{socialCappedNote(plan.cappedReason)}</p>}
        {plan.status === "cancelled" && <p className="text-xs text-muted-foreground">This post was stopped before it finished.</p>}
        {plan.review === "changes_requested" && plan.reviewNote && (
          <p className="rounded-md bg-muted px-3 py-2 text-sm"><span className="font-medium">Changes needed:</span> {plan.reviewNote}</p>
        )}

        {editing ? (
          <div className="space-y-2">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={14} aria-label="Post text" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={handleSave} disabled={busy} className="cursor-pointer">
                {busy ? <Spinner /> : <Check className="size-4" />} Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(plan.finalPost ?? ""); }} className="cursor-pointer">
                Cancel
              </Button>
            </div>
          </div>
        ) : text ? (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {text}
            </ReactMarkdown>
          </div>
        ) : null}

        {plan.review && !editing && (
          <div className="space-y-2 border-t pt-3">
            {plan.review !== "posted" && plan.review !== "approved" && (
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="Note for changes (optional), e.g. Use the holiday concert photo"
                aria-label="Review note"
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={handleCopy} className="cursor-pointer">
                <Copy className="size-4" /> Copy post
              </Button>
              {plan.review !== "posted" && (
                <Button size="sm" variant="secondary" onClick={() => { setDraft(plan.finalPost ?? ""); setEditing(true); }} className="cursor-pointer">
                  <Pencil className="size-4" /> Edit
                </Button>
              )}
              {(plan.review === "needs_review" || plan.review === "changes_requested") && (
                <>
                  <Button size="sm" onClick={() => move("approved", "Approved and ready to post.")} disabled={busy} className="cursor-pointer">
                    <Check className="size-4" /> Approve
                  </Button>
                  {plan.review === "needs_review" && (
                    <Button size="sm" variant="ghost" disabled={busy} className="cursor-pointer"
                      onClick={async () => { if (await move("changes_requested", "Marked as needing changes.", note)) setNote(""); }}>
                      <MessageSquareWarning className="size-4" /> Request changes
                    </Button>
                  )}
                  {plan.review === "changes_requested" && (
                    <Button size="sm" variant="ghost" disabled={busy} className="cursor-pointer"
                      onClick={() => move("needs_review", "Sent back for review.")}>
                      <Undo2 className="size-4" /> Back to review
                    </Button>
                  )}
                </>
              )}
              {plan.review === "approved" && (
                <>
                  <Button size="sm" onClick={() => move("posted", "Marked as posted.")} disabled={busy} className="cursor-pointer">
                    <Send className="size-4" /> Mark posted
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => move("needs_review", "Approval undone.")} disabled={busy} className="cursor-pointer">
                    <Undo2 className="size-4" /> Undo approval
                  </Button>
                </>
              )}
              {plan.review === "posted" && (
                <Button size="sm" variant="ghost" onClick={() => move("approved", "Moved back to approved.")} disabled={busy} className="cursor-pointer">
                  <Undo2 className="size-4" /> Not posted yet
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
