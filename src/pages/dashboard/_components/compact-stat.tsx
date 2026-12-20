import type { ElementType, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

/** One slim row for a dashboard number that is zero, so quiet areas don't take a full tile. */
export function CompactStat({ label, value, sub, icon: Icon, to }: {
  label: string;
  value: number;
  sub: string;
  icon: ElementType;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-sm transition-colors hover:bg-muted/60"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="font-medium">{label}</span>
      <span className="tabular-nums font-semibold">{value}</span>
      <span className="min-w-0 flex-1 text-xs leading-tight text-muted-foreground">{sub}</span>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
    </Link>
  );
}

/** Collapsed card: title and a short "nothing here" line in place of a big empty panel. */
export function EmptyLine({ title, message, icon: Icon, to, action }: {
  title: string;
  message: string;
  icon: ElementType;
  to: string;
  action: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border bg-card px-4 py-2.5 text-sm transition-colors hover:bg-muted/60"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="font-semibold">{title}</span>
      <span className="min-w-0 flex-1 leading-tight text-muted-foreground">{message}</span>
      <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground group-hover:text-primary">
        {action} <ChevronRight className="size-3.5" aria-hidden />
      </span>
    </Link>
  );
}
