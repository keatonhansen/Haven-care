import { useStaffSession } from "@/lib/staff-session.ts";
import { useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { format, parseISO } from "date-fns";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { PHI_FIELD_LABELS, maskedValue, type PhiField } from "@/convex/securityLogic.ts";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";

type Props = {
  leadId: Id<"leads">;
  field: PhiField;
  /** Whether there is a value at all (the full value only comes from the server on reveal) */
  hasValue: boolean;
  /** What to show while hidden; defaults to dots */
  masked?: string | null;
  /** Shows the value as a date */
  asDate?: boolean;
  className?: string;
};

const formatValue = (value: string, asDate: boolean | undefined) => {
  if (!asDate || !/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  return format(parseISO(value.slice(0, 10)), "MMMM d, yyyy");
};

/** A masked sensitive value. Revealing it fetches the value and records a PHI_VIEW in the audit log. */
export default function SensitiveValue({ leadId, field, hasValue, masked, asDate, className }: Props) {
  const reveal = useMutation(api.security.revealField);
  const sessionId = useStaffSession();
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = PHI_FIELD_LABELS[field];

  if (!hasValue) return <span className={cn("text-sm text-muted-foreground", className)}>Not recorded</span>;

  const show = async () => {
    setBusy(true);
    try {
      const v = await reveal({ leadId, field, sessionId: sessionId ?? undefined });
      setValue(v ?? "");
    } catch (e) {
      toast.error(e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string" ? (e.data as { message: string }).message : `Couldn't show the ${label.toLowerCase()}`);
    } finally {
      setBusy(false);
    }
  };

  const shown = value !== null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2 text-sm", className)}>
      <span className={cn(!shown && "tracking-wider text-muted-foreground", "whitespace-pre-wrap")}>
        {shown ? formatValue(value, asDate) || "Not recorded" : masked ?? maskedValue(field, "x")}
      </span>
      <button
        type="button"
        onClick={shown ? () => setValue(null) : () => void show()}
        disabled={busy}
        aria-label={shown ? `Hide ${label}` : `Show ${label}`}
        className="no-print inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary/10 cursor-pointer max-md:min-h-11"
      >
        {busy ? <Spinner className="size-3" /> : shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}
