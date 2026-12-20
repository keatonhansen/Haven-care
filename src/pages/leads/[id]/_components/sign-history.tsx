import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { Send, CheckCircle2, Clock, XCircle } from "lucide-react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { FileSignature } from "lucide-react";

interface Props {
  leadId: Id<"leads">;
}

const statusConfig = {
  pending: {
    label: "Sent for Signature",
    icon: Send,
    color: "text-blue-600",
    bg: "bg-blue-100 dark:bg-blue-950/40",
    dot: "bg-blue-400",
  },
  signed: {
    label: "Signed",
    icon: CheckCircle2,
    color: "text-green-700",
    bg: "bg-green-100 dark:bg-green-950/40",
    dot: "bg-green-500",
  },
  expired: {
    label: "Expired",
    icon: XCircle,
    color: "text-muted-foreground",
    bg: "bg-muted/50",
    dot: "bg-muted-foreground/40",
  },
} as const;

export default function SignHistory({ leadId }: Props) {
  const requests = useQuery(api.signRequests.listForLead, { leadId });

  if (requests === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (requests.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileSignature />
          </EmptyMedia>
          <EmptyTitle>No signature requests yet</EmptyTitle>
          <EmptyDescription>
            Send a document for e-signature from the Documents tab
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        {/* Timeline line */}
        <div className="absolute left-5 top-0 bottom-0 w-px bg-border" />

        <div className="space-y-4">
          {requests.map((req) => {
            const cfg = statusConfig[req.status];
            const Icon = cfg.icon;
            const date = req.signedAt ?? req._creationTime;
            const displayDate =
              typeof date === "string"
                ? format(new Date(date), "MMM d, yyyy h:mm a")
                : format(new Date(date), "MMM d, yyyy h:mm a");

            return (
              <div key={req._id} className="flex gap-4 relative pl-2">
                {/* Icon bubble */}
                <div
                  className={cn(
                    "relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0",
                    cfg.bg,
                  )}
                >
                  <Icon className={cn("w-3 h-3", cfg.color)} />
                </div>

                {/* Content */}
                <div className="flex-1 bg-card border rounded-xl px-4 py-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div>
                      <p className="font-medium text-sm">{req.docLabel}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Sent to{" "}
                        <span className="text-foreground font-medium">{req.recipientName}</span>
                        {" "}({req.recipientEmail})
                      </p>
                    </div>
                    <span
                      className={cn(
                        "text-xs px-2 py-0.5 rounded-full font-medium shrink-0",
                        cfg.bg,
                        cfg.color,
                      )}
                    >
                      {cfg.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 mt-2 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {req.status === "signed" && req.signedAt
                        ? `Signed ${format(new Date(req.signedAt), "MMM d, yyyy 'at' h:mm a")}`
                        : `Sent ${format(new Date(req._creationTime), "MMM d, yyyy 'at' h:mm a")}`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
