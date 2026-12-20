import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { ArrowRight, BellRing, FileCheck2, X } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import { STATUS_TONES } from "@/lib/status-tones.ts";

type Props = {
  locationId: Id<"locations"> | undefined;
  /** Dashboard shows a short list that links to the inbox; the inbox lets staff dismiss. */
  compact?: boolean;
};

/** Scans and faxes that matched a document someone was waiting for or missing. */
export default function ScanAlerts({ locationId, compact = false }: Props) {
  const alerts = useQuery(api.scanAlerts.listOpen, { locationId });
  const dismiss = useMutation(api.scanAlerts.dismissAlert);
  if (!alerts || alerts.length === 0) return null;
  const shown = compact ? alerts.slice(0, 3) : alerts;

  return (
    <div className={cn("rounded-xl border p-3", STATUS_TONES.warning.soft)}>
      <div className="flex items-center gap-2">
        <BellRing className={cn("size-4 shrink-0", STATUS_TONES.warning.icon)} aria-hidden />
        <p className="flex-1 text-sm font-semibold">
          {alerts.length === 1 ? "A document you needed has arrived" : `${alerts.length} documents you needed have arrived`}
        </p>
        {compact && (
          <Link to="/scan-inbox" className="flex min-h-11 md:min-h-0 shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold hover:underline">
            Review <ArrowRight className="size-3" />
          </Link>
        )}
      </div>
      <ul className="mt-2 space-y-1.5">
        <AnimatePresence initial={false}>
          {shown.map((a) => (
            <motion.li
              key={a._id}
              layout
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 rounded-lg bg-white/70 px-2.5 py-2 text-sm"
            >
              <FileCheck2 className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {a.label} for {a.personName}
                </p>
                <p className="text-xs">
                  {a.kind === "awaited" ? "You were waiting for this" : "Was missing from the record"}
                  {a.detail ? ` · ${a.detail}` : ""}
                </p>
              </div>
              {!compact && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 shrink-0 cursor-pointer text-amber-900 hover:bg-amber-100"
                  title="Dismiss alert"
                  onClick={() => void dismiss({ id: a._id }).catch((err) => toast.error(errorText(err, "Couldn't dismiss")))}
                >
                  <X className="size-4" />
                </Button>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {compact && alerts.length > shown.length && <p className="mt-1.5 text-xs">and {alerts.length - shown.length} more</p>}
    </div>
  );
}
