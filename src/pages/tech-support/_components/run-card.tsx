import ReactMarkdown from "react-markdown";
import { format, formatDistanceToNow } from "date-fns";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { friendlyTechSupportError, techSupportCappedNote } from "@/convex/techSupportLogic.ts";
import type { StatusTone } from "@/lib/status-tones.ts";

export type RunStatus = "running" | "completed" | "failed" | "cancelled" | "capped";

const STATUS_LABEL: Record<RunStatus, { tone: StatusTone; label: string }> = {
  running: { tone: "info", label: "Working on it" },
  completed: { tone: "success", label: "Answered" },
  capped: { tone: "warning", label: "Stopped early" },
  cancelled: { tone: "warning", label: "Stopped" },
  failed: { tone: "critical", label: "Didn't finish" },
};

type Props = {
  title: string;
  startedAt: string;
  subtitle?: string;
  status: RunStatus;
  answer: string | null;
  errorCode: string | null;
  cappedReason: string | null;
  runningText: string;
  children?: React.ReactNode;
};

/** One saved Tech Support Resolver run: its status, a friendly error, or the Markdown answer. */
export default function RunCard(props: Props) {
  const s = STATUS_LABEL[props.status];
  const started = new Date(props.startedAt);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        <CardTitle className="text-base flex-1 min-w-48 break-words">
          {props.title}
          <span className="block text-xs font-normal text-muted-foreground">
            {props.subtitle ? `${props.subtitle} · ` : ""}
            {format(started, "MMM d, h:mm a")} · {formatDistanceToNow(started, { addSuffix: true })}
          </span>
        </CardTitle>
        <StatusBadge tone={s.tone} size="md">{s.label}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {props.children}
        {props.status === "running" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> {props.runningText}
          </p>
        )}
        {props.status === "failed" && <p className="text-sm">{friendlyTechSupportError(props.errorCode)}</p>}
        {props.status === "capped" && (
          <p className="text-xs text-muted-foreground">{techSupportCappedNote(props.cappedReason)}</p>
        )}
        {props.status === "cancelled" && (
          <p className="text-xs text-muted-foreground">This was stopped before it finished.</p>
        )}
        {props.answer && (
          <div className="prose prose-sm max-w-none break-words [&_a]:text-primary [&_a]:underline">
            <ReactMarkdown components={{ a: (p) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>
              {props.answer}
            </ReactMarkdown>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
