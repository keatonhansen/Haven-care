import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import ReactMarkdown from "react-markdown";
import { format, formatDistanceToNow } from "date-fns";
import { CalendarClock, Sparkles, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { cappedReadingNote, friendlyReadingError } from "@/convex/futureTellerLogic.ts";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import type { StatusTone } from "@/lib/status-tones.ts";

type Reading = Doc<"future_readings">;

const STATUS_LABEL: Record<Reading["status"], { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Writing" },
  completed: { tone: "success", label: "Ready" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "warning", label: "Didn't come through" },
};

/** A refused start, as a friendly sentence: the agent's code or the app's own. */
function errorMessage(error: unknown): string {
  const code =
    error instanceof ConvexError && typeof error.data?.code === "string" ? error.data.code : null;
  return friendlyReadingError(code);
}

function ReadingCard({ reading }: { reading: Reading }) {
  const s = STATUS_LABEL[reading.status];
  const started = new Date(reading.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48">
          {format(started, "EEEE, MMM d")}
          <span className="block text-xs font-normal text-muted-foreground">
            {reading.trigger === "scheduled" ? "Daily reading" : "Asked for"} ·{" "}
            {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {reading.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> The Future Teller is gazing ahead. Your reading appears here in a moment.
          </p>
        )}
        {reading.status === "failed" && <p className="text-sm">{friendlyReadingError(reading.errorCode)}</p>}
        {reading.status === "capped" && <p className="text-xs text-muted-foreground">{cappedReadingNote(reading.cappedReason)}</p>}
        {reading.status === "cancelled" && <p className="text-xs text-muted-foreground">This reading was stopped before it finished.</p>}
        {reading.reading && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
              {reading.reading}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function FutureTellerInner() {
  const status = useQuery(api.futureTeller.status);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(api.futureTeller.list, {}, { initialNumItems: 10 });
  const readNow = useMutation(api.futureTeller.readNow);
  const setDaily = useMutation(api.futureTeller.setDaily);
  const [starting, setStarting] = useState(false);

  const handleRead = async () => {
    setStarting(true);
    try {
      await readNow({});
      toast.success("The Future Teller is writing your reading.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStarting(false);
    }
  };

  const handleDaily = async (enabled: boolean) => {
    try {
      await setDaily({ enabled });
      toast.success(enabled ? "Daily reading turned on." : "Daily reading turned off.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <WandSparkles className="size-5 text-primary" /> Future Teller
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            A light-hearted, encouraging reading for your day, written by AI just for you. Only you can see your readings.
          </p>
        </div>
        <Button onClick={handleRead} disabled={starting || !status || status.running} className="cursor-pointer">
          {starting ? <Spinner /> : <Sparkles className="size-4" />} Read my future
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="flex flex-wrap items-center gap-3">
          <CalendarClock className="size-5 text-primary shrink-0" />
          <div className="flex-1 min-w-48">
            <p className="text-sm font-medium">Daily reading</p>
            <p className="text-xs text-muted-foreground">
              {status?.dailyEnabled
                ? "On. A new reading arrives here every morning. Each one uses AI credits."
                : "Off. Turn it on to get a fresh reading every morning. Each one uses AI credits."}
            </p>
          </div>
          {status ? (
            <Switch checked={status.dailyEnabled} onCheckedChange={handleDaily} aria-label="Daily reading" className="cursor-pointer" />
          ) : <Skeleton className="h-5 w-9" />}
        </CardContent>
      </Card>

      {pageStatus === "LoadingFirstPage" ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 w-full" />)}
        </div>
      ) : results.length === 0 && pageStatus === "Exhausted" ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><WandSparkles /></EmptyMedia>
            <EmptyTitle>No readings yet</EmptyTitle>
            <EmptyDescription>Ask for a reading now, or turn on the daily reading to get one every morning.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="space-y-4">
          {results.map((r) => <ReadingCard key={r._id} reading={r} />)}
          {pageStatus === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => loadMore(10)} className="cursor-pointer">Load older readings</Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function FutureTellerPage() {
  return (
    <>
      <AuthLoading>
        <div className="p-6 max-w-3xl mx-auto"><Skeleton className="h-40 w-full" /></div>
      </AuthLoading>
      <Unauthenticated>
        <div className="p-6 max-w-xl mx-auto">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><WandSparkles /></EmptyMedia>
              <EmptyTitle>Sign in to see your future</EmptyTitle>
              <EmptyDescription>The Future Teller writes readings only for signed-in users.</EmptyDescription>
            </EmptyHeader>
            <SignInButton />
          </Empty>
        </div>
      </Unauthenticated>
      <Authenticated>
        <FutureTellerInner />
      </Authenticated>
    </>
  );
}
