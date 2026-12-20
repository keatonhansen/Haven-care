import { Printer, ScanLine, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";

const SOURCES = {
  fax: { label: "Fax", icon: Printer, className: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200" },
  scan: { label: "Printer scan", icon: ScanLine, className: "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200" },
  app: { label: "In-app", icon: Smartphone, className: "bg-muted text-muted-foreground" },
} as const;

/** Shows how a document arrived: fax, printer scan, or scanned in the app. */
export default function SourceBadge({ source }: { source: keyof typeof SOURCES }) {
  const s = SOURCES[source];
  return (
    <Badge variant="secondary" className={`gap-1 border-0 text-[11px] ${s.className}`}>
      <s.icon className="size-3" />{s.label}
    </Badge>
  );
}
