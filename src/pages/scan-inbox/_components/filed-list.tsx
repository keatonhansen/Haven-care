import { Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import type { InboxData } from "../_lib/inbox.ts";
import { targetLabel } from "../_lib/inbox.ts";

/** The last documents filed, with a link to where each one went. */
export default function FiledList({ filed }: { filed: InboxData["filed"] }) {
  if (filed.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-muted-foreground">Recently filed</h2>
      <div className="divide-y rounded-xl border bg-card">
        {filed.map((f) => {
          const to = f.filedLeadId ? `/leads/${f.filedLeadId}?tab=documents` : f.filedUserId ? "/compliance?tab=certifications" : null;
          return (
            <div key={f._id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-700" />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{targetLabel(f.filedTarget) ?? "Document"}</span>
                {" for "}
                {to ? <Link to={to} className="cursor-pointer underline-offset-2 hover:underline">{f.filedPersonName}</Link> : f.filedPersonName}
              </span>
              <span className="text-xs text-muted-foreground">{f.filedByName} · {formatDistanceToNow(new Date(f.filedAt), { addSuffix: true })}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
