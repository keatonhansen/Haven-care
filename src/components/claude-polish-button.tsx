import { useState } from "react";
import { useAction } from "convex/react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/**
 * Rewrites a typed note into clear, professional wording with Claude.
 * The result goes back into the text box for the person to check; nothing is saved here.
 */
export default function ClaudePolishButton({
  text, onResult, locationId, className,
}: {
  text: string;
  onResult: (next: string, previous: string) => void;
  locationId?: Id<"locations">;
  className?: string;
}) {
  const polish = useAction(api.draftingAI.polishNote);
  const perms = usePermissions();
  const [busy, setBusy] = useState(false);
  if (!perms.can("ai_assistant", "edit")) return null;

  const handleClick = async () => {
    setBusy(true);
    try {
      const { draft } = await polish({ text, locationId });
      onResult(draft, text);
      toast.success("Claude tidied your note. Check it before saving.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't reach Claude. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button type="button" variant="ghost" size="sm" onClick={handleClick} disabled={busy || !text.trim()} className={className ?? "cursor-pointer"}>
      {busy ? <Spinner /> : <Sparkles className="w-3.5 h-3.5 mr-1 text-primary" />}Tidy with Claude
    </Button>
  );
}
