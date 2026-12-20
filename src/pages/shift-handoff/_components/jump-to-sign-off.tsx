import { ArrowDown, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils.ts";

/** Small sticky link at the top; the sign-off itself stays at the end so people read first. */
export default function JumpToSignOff({ signed, count }: { signed: boolean; count: number }) {
  const jump = () => {
    const card = document.getElementById("sign-off");
    card?.scrollIntoView({ behavior: "smooth", block: "start" });
    card?.focus({ preventScroll: true });
  };
  return (
    <div className="no-print sticky top-0 z-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-1.5 bg-background/95 backdrop-blur border-b flex justify-end">
      <button
        type="button"
        onClick={jump}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold cursor-pointer max-md:min-h-11",
          signed ? "text-emerald-800 hover:bg-emerald-50" : "text-primary hover:bg-primary/10",
        )}
      >
        {signed ? <CheckCircle2 className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />}
        {signed ? "You signed" : "Jump to sign-off"}
        <span className="font-normal text-muted-foreground">· {count} signed</span>
      </button>
    </div>
  );
}
