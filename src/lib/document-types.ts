export * from "@/convex/documentTypes.ts";

export type DocStatus = "not_started" | "sent" | "signed" | "received" | "na";

export const STATUS_CONFIG: Record<
  DocStatus,
  { label: string; color: string; bg: string; dot: string }
> = {
  not_started: {
    label: "Not Started",
    color: "text-muted-foreground",
    bg: "bg-muted/50",
    dot: "bg-muted-foreground/40",
  },
  sent: {
    label: "Sent",
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/30",
    dot: "bg-blue-400",
  },
  signed: {
    label: "Signed",
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-50 dark:bg-violet-950/30",
    dot: "bg-violet-400",
  },
  received: {
    label: "Received",
    color: "text-green-700 dark:text-green-400",
    bg: "bg-green-50 dark:bg-green-950/30",
    dot: "bg-green-500",
  },
  na: {
    label: "N/A",
    color: "text-muted-foreground",
    bg: "bg-muted/30",
    dot: "bg-muted-foreground/30",
  },
};
