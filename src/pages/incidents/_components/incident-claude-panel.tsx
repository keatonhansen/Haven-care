import { useState } from "react";
import { useAction } from "convex/react";
import { HelpCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { IncidentDraft } from "@/convex/draftingLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

/** Rough notes in, a factual incident write-up out. The form is filled for review; nothing is saved here. */
export default function IncidentClaudePanel({
  incidentType, residentName, place, leadId, locationId, onDraft,
}: {
  incidentType: string;
  residentName?: string;
  place?: string;
  leadId?: Id<"leads">;
  locationId?: Id<"locations">;
  onDraft: (draft: IncidentDraft) => void;
}) {
  const draftIncident = useAction(api.draftingAI.draftIncident);
  const perms = usePermissions();
  const [open, setOpen] = useState(false);
  const [rough, setRough] = useState("");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  if (!perms.can("ai_assistant", "edit")) return null;

  const handleDraft = async () => {
    setBusy(true);
    try {
      const draft = await draftIncident({ roughNotes: rough, incidentType, residentName, place, leadId, locationId });
      onDraft(draft);
      setMissing(draft.missing);
      toast.success("Claude filled in the report. Check every detail before saving.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't reach Claude. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2.5 text-sm text-left hover:bg-primary/10 transition-colors cursor-pointer"
      >
        <Sparkles className="w-4 h-4 text-primary shrink-0" />
        <span><span className="font-medium">Write it with Claude.</span> <span className="text-muted-foreground">Type what happened in your own words and Claude drafts the report.</span></span>
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
      <p className="text-sm font-medium flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-primary" />What happened, in your own words</p>
      <Textarea
        value={rough} onChange={(e) => setRough(e.target.value)} rows={3} maxLength={4000} autoFocus
        placeholder="found mary on floor by bed around 2am, said she slipped going to bathroom, no pain, helped up w/ 2 staff, checked vitals, called nurse"
        className="bg-background"
      />
      <div className="flex items-center gap-2 justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} className="cursor-pointer">Close</Button>
        <Button type="button" size="sm" onClick={handleDraft} disabled={busy || !rough.trim()} className="cursor-pointer">
          {busy ? <Spinner /> : <Sparkles className="w-3.5 h-3.5 mr-1" />}Draft report
        </Button>
      </div>
      {missing.length > 0 && (
        <div className="rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-2.5 text-sm">
          <p className="font-medium flex items-center gap-1.5 text-amber-900 dark:text-amber-200"><HelpCircle className="w-4 h-4" />Consider adding</p>
          <ul className="mt-1 list-disc pl-5 text-amber-900/90 dark:text-amber-100/90 space-y-0.5">
            {missing.map((m) => <li key={m}>{m}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
