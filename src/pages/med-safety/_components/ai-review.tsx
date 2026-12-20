import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import ReactMarkdown from "react-markdown";
import { format, formatDistanceToNow, parseISO, subDays } from "date-fns";
import { toast } from "sonner";
import { Bot, Sparkles } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";
import { errorMessage } from "@/lib/physician-orders.ts";
import { localDay } from "@/lib/med-safety.ts";

type ReviewStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "capped";

const STATUS: Record<ReviewStatus, { tone: StatusTone; label: string }> = {
  queued: { tone: "info", label: "Starting" },
  running: { tone: "info", label: "Reviewing" },
  completed: { tone: "success", label: "Done" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

function ReviewList({ locationId }: { locationId: Id<"locations"> }) {
  const reviews = useQuery(api.emarReviews.list, { locationId });
  if (reviews === undefined) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>;
  }
  if (reviews.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Bot /></EmptyMedia>
          <EmptyTitle>No AI reviews yet</EmptyTitle>
          <EmptyDescription>Run a review to have the AI check a day's medication pass for missed doses, refusals and PRN follow-ups.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      {reviews.map((r) => {
        const s = STATUS[r.status];
        const created = new Date(r.createdAt);
        return (
          <Card key={r._id}>
            <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
              <CardTitle className="text-base flex-1 min-w-48 break-words">
                Review of {format(parseISO(r.reviewDate), "EEE, MMM d")}
                <span className="block text-xs font-normal text-muted-foreground">
                  {r.trigger === "scheduled" ? "Daily review" : `Run by ${r.requestedByName}`} · {r.doseCount} doses ·{" "}
                  {formatDistanceToNow(created, { addSuffix: true })}
                </span>
              </CardTitle>
              <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
            </CardHeader>
            <CardContent className="space-y-3">
              {(r.status === "queued" || r.status === "running") && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> The AI is reading the medication record. This can take a minute or two.</p>
              )}
              {r.errorMessage && <p className="text-sm">{r.errorMessage}</p>}
              {r.status === "capped" && <p className="text-xs text-muted-foreground">The review stopped early. What it found so far is below.</p>}
              {r.summary && (
                <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline [&_table]:block [&_table]:overflow-x-auto">
                  <ReactMarkdown components={{ a: (p) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>{r.summary}</ReactMarkdown>
                </div>
              )}
              {r.status === "completed" && (
                <p className="text-xs text-muted-foreground">AI suggestions support, and never replace, a nurse's clinical judgement.</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function DailySwitch({ locationId }: { locationId: Id<"locations"> }) {
  const schedule = useQuery(api.emarReviews.getSchedule, { locationId });
  const setSchedule = useMutation(api.emarReviews.setSchedule);
  const [saving, setSaving] = useState(false);
  if (!schedule) return <Skeleton className="h-6 w-56" />;

  const toggle = async (enabled: boolean) => {
    setSaving(true);
    try {
      await setSchedule({ locationId, enabled });
      toast.success(enabled ? "Daily AI review turned on" : "Daily AI review turned off");
    } catch (err) {
      toast.error(errorMessage(err, "Could not change the daily review"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start gap-3">
      <Switch
        id="daily-ai-review"
        checked={schedule.enabled}
        disabled={!schedule.canManage || saving}
        onCheckedChange={toggle}
        className="cursor-pointer mt-0.5"
      />
      <div>
        <Label htmlFor="daily-ai-review" className="cursor-pointer">Review yesterday every morning</Label>
        <p className="text-xs text-muted-foreground">
          {schedule.enabled
            ? `On, set by ${schedule.ownerName ?? "a nurse"}. Runs about 6:20 AM.`
            : schedule.canManage ? "Off. Each review uses AI credits." : "Off. A nurse can turn this on."}
        </p>
      </div>
    </div>
  );
}

/** Med Safety tab: the EMAR Clinical Review Agent's saved reviews for one community. */
export default function AiReview() {
  const currentUser = useQuery(api.users.getCurrentUser);
  const locations = useQuery(api.locations.list);
  const runNow = useMutation(api.emarReviews.runNow);
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState(() => localDay(new Date()));
  const [starting, setStarting] = useState(false);

  if (currentUser === undefined || locations === undefined) return <Skeleton className="h-64 w-full" />;
  const isCorporate = currentUser?.role === "corporate";
  const locationId = (picked ?? currentUser?.locationId ?? currentUser?.homeLocationId ?? (isCorporate ? locations[0]?._id : undefined)) as Id<"locations"> | undefined;
  if (!locationId) {
    return <p className="text-sm text-muted-foreground">You need to be assigned to a community to use the AI reviewer.</p>;
  }
  const dayOptions = Array.from({ length: 7 }, (_, i) => localDay(subDays(new Date(), i)));

  const start = async () => {
    setStarting(true);
    try {
      await runNow({ locationId, day });
      toast.success("Review started. It will appear below when it's done.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not start the review"));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            {isCorporate && (
              <div className="space-y-1.5">
                <Label>Community</Label>
                <Select value={locationId} onValueChange={setPicked}>
                  <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Day</Label>
              <Select value={day} onValueChange={setDay}>
                <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {dayOptions.map((d, i) => (
                    <SelectItem key={d} value={d}>{i === 0 ? "Today" : i === 1 ? "Yesterday" : format(parseISO(d), "EEE, MMM d")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={start} disabled={starting} className="cursor-pointer">
              {starting ? <Spinner /> : <Sparkles className="w-4 h-4" />} Run AI review
            </Button>
          </div>
          <DailySwitch locationId={locationId} />
        </CardContent>
      </Card>
      <ReviewList locationId={locationId} />
    </div>
  );
}
