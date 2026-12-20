import { format } from "date-fns";
import { History } from "lucide-react";

/** Shown on a floor screen when it is displaying the saved copy instead of live data. */
export default function SavedCopyNote({ savedAt }: { savedAt: string | null }) {
  if (!savedAt) return null;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
      <History className="w-4 h-4 shrink-0" />
      Saved copy from {format(new Date(savedAt), "MMM d, h:mm a")}. It will refresh when you're back online.
    </div>
  );
}
