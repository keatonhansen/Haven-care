import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { CalendarClock, Play, Share2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { friendlySocialError, type ReviewState } from "@/convex/socialMediaLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import PostCard from "./_components/post-card.tsx";

type Filter = ReviewState | "all";

const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: "needs_review", label: "To review", empty: "Nothing waiting for review. New drafts land here." },
  { value: "approved", label: "Ready to post", empty: "No approved posts waiting to go out." },
  { value: "changes_requested", label: "Changes", empty: "No posts need changes." },
  { value: "posted", label: "Posted", empty: "No posts marked as posted yet." },
  { value: "all", label: "All", empty: "Write a post now, or turn on the daily post." },
];

/** The message to show for a refused start: the agent's code, mapped to a friendly sentence. */
function startErrorMessage(error: unknown): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data: { code?: unknown; message?: unknown } = error.data;
    if (data.code === "CONFLICT" || data.code === "FORBIDDEN" || data.code === "UNAUTHENTICATED") {
      return typeof data.message === "string" ? data.message : "You can't run the social media assistant.";
    }
    return friendlySocialError(typeof data.code === "string" ? data.code : null);
  }
  return friendlySocialError(null);
}

function SocialMediaInner() {
  const [filter, setFilter] = useState<Filter>("needs_review");
  const status = useQuery(api.socialMedia.status);
  const counts = useQuery(api.socialMedia.reviewCounts);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.socialMedia.list, filter === "all" ? {} : { review: filter }, { initialNumItems: 10 },
  );
  const runNow = useMutation(api.socialMedia.runNow);
  const setDaily = useMutation(api.socialMedia.setDaily);
  const [starting, setStarting] = useState(false);

  const handleRun = async () => {
    setStarting(true);
    try {
      await runNow({ day: format(new Date(), "EEEE, MMMM d, yyyy") });
      setFilter("all");
      toast.success("Post started. It will appear for review when it's ready.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleDaily = async (enabled: boolean) => {
    try {
      await setDaily({ enabled });
      toast.success(enabled ? "Daily post turned on." : "Daily post paused.");
    } catch (error) {
      toast.error(startErrorMessage(error));
    }
  };

  const countFor = (f: Filter) =>
    f === "needs_review" ? counts?.needsReview : f === "approved" ? counts?.approved : undefined;
  const current = FILTERS.find((f) => f.value === filter) ?? FILTERS[0];

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Share2 className="size-5 text-primary" /> Social Media
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Each day the Social Media Content Assistant looks at what's trending and drafts a post built to spread: hooks, a short video script, captions for Instagram, Facebook and LinkedIn, and when to post. The marketing director edits, approves, copies and marks it posted. It never uses resident names or health details.
          </p>
        </div>
        <Button onClick={handleRun} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Play className="size-4" />} Write a post now
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Daily post (every morning, about 6:30am)</p>
            <p className="text-xs text-muted-foreground">
              {status?.dailyEnabled
                ? `On${status.updatedByName ? `, turned on by ${status.updatedByName}` : ""}. Each post uses AI credits.`
                : "Off. Turn it on to get a fresh post to review every morning. Each post uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch checked={status.dailyEnabled} onCheckedChange={handleDaily} aria-label="Daily post" className="cursor-pointer" />
          ) : <Skeleton className="h-5 w-9" />}
        </CardContent>
      </Card>

      <Tabs value={filter} onValueChange={(v) => setFilter(FILTERS.find((f) => f.value === v)?.value ?? "needs_review")}>
        <TabsList className="flex-wrap h-auto">
          {FILTERS.map((f) => {
            const n = countFor(f.value);
            return (
              <TabsTrigger key={f.value} value={f.value} className="cursor-pointer">
                {f.label}{n ? ` (${n >= 100 ? "99+" : n})` : ""}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {pageStatus === "LoadingFirstPage" ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}
        </div>
      ) : results.length === 0 && pageStatus === "Exhausted" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Share2 /></EmptyMedia>
            <EmptyTitle>No posts here</EmptyTitle>
            <EmptyDescription>{current.empty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((p) => <PostCard key={p._id} plan={p} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older posts</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function SocialMediaPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Share2 /></EmptyMedia>
              <EmptyTitle>Sign in to see social media posts</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <SocialMediaInner />
      </Authenticated>
    </>
  );
}
