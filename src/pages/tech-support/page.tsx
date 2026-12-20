import { useState, type FormEvent } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useConvexAuth, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { LifeBuoy, Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { friendlyTechSupportError, ISSUE_MAX_LENGTH, validateIssue } from "@/convex/techSupportLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import RunCard from "./_components/run-card.tsx";
import DailyDigests from "./_components/daily-digests.tsx";

const APP_CODES = new Set(["UNAUTHENTICATED", "BAD_REQUEST", "FORBIDDEN"]);

/** Our own validation messages show as-is; agent codes map to a friendly sentence. */
function submitErrorMessage(error: unknown): string {
  if (error instanceof ConvexError && error.data && typeof error.data === "object") {
    const data = error.data as { code?: unknown; message?: unknown };
    if (typeof data.code === "string" && APP_CODES.has(data.code) && typeof data.message === "string") return data.message;
    return friendlyTechSupportError(typeof data.code === "string" ? data.code : null);
  }
  return friendlyTechSupportError(null);
}

function IssueForm() {
  const submit = useMutation(api.techSupport.submit);
  const [issue, setIssue] = useState("");
  const [sending, setSending] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = validateIssue(issue);
    if (!checked.ok) {
      toast.error(checked.message);
      return;
    }
    setSending(true);
    try {
      await submit({ issue: checked.issue, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setIssue("");
      toast.success("Sent. Tech Support's answer will appear below.");
    } catch (error) {
      // Keep what they typed so they can try again.
      toast.error(submitErrorMessage(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <Card className="py-4">
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-3">
          <label htmlFor="issue" className="text-sm font-medium">What's going wrong?</label>
          <Textarea
            id="issue"
            value={issue}
            onChange={(e) => setIssue(e.target.value)}
            maxLength={ISSUE_MAX_LENGTH}
            rows={4}
            placeholder="The med pass screen freezes on the hallway tablet when I tap Give."
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Don't include passwords or resident health details.</p>
            <Button type="submit" disabled={sending || !issue.trim()} className="cursor-pointer">
              {sending ? <Spinner /> : <Send className="size-4" />} Get help
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function MyRequests() {
  const { results, status, loadMore } = usePaginatedQuery(api.techSupport.listMine, {}, { initialNumItems: 10 });
  if (status === "LoadingFirstPage") {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>;
  }
  if (results.length === 0 && status === "Exhausted") {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><LifeBuoy /></EmptyMedia>
          <EmptyTitle>No issues yet</EmptyTitle>
          <EmptyDescription>Describe a problem above and Tech Support will walk you through a fix.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      {results.map((r) => (
        <RunCard
          key={r._id}
          title={r.issue.length > 90 ? `${r.issue.slice(0, 90)}…` : r.issue}
          startedAt={r.createdAt}
          status={r.status}
          answer={r.answer}
          errorCode={r.errorCode}
          cappedReason={r.cappedReason}
          runningText="Tech Support is working on this. The answer appears here in a minute or two."
        />
      ))}
      {status === "CanLoadMore" && (
        <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older issues</Button>
      )}
    </div>
  );
}

function TechSupportInner() {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  const isLeader = me?.role === "corporate" || me?.role === "admin";
  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2">
          <LifeBuoy className="size-5 text-primary" /> Tech Support
        </h1>
        <p className="text-sm text-muted-foreground text-pretty">
          Stuck on a screen, a device, or a printer? Describe it and our Tech Support Resolver sends step-by-step help.
        </p>
      </div>
      <IssueForm />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Your issues</h2>
        <MyRequests />
      </section>
      {isLeader && <DailyDigests />}
    </div>
  );
}

export default function TechSupportPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-3xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><LifeBuoy /></EmptyMedia>
              <EmptyTitle>Sign in to get tech support</EmptyTitle>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <TechSupportInner />
      </Authenticated>
    </>
  );
}
