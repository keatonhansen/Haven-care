import { useState } from "react";
import { useMutation } from "convex/react";
import { format } from "date-fns";
import { toast } from "sonner";
import { MessageSquarePlus, StickyNote } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { ResidentHandoffNote } from "@/convex/handoff.ts";
import { MAX_RESIDENT_NOTE, residentNoteProblem } from "@/convex/handoffLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, type Target } from "../_lib/target.ts";

type Props = { leadId: Id<"leads">; residentName: string; notes: ResidentHandoffNote[]; target: Target };

/** Optional short notes about one resident from the outgoing shift, each with its author and time. */
export default function ResidentNotes({ leadId, residentName, notes, target }: Props) {
  const add = useMutation(api.handoff.addResidentNote);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (draft === null) return;
    const problem = residentNoteProblem(draft);
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await add({ ...target, leadId, text: draft });
      setDraft(null);
      toast.success("Note saved for the next shift");
    } catch (err) {
      toast.error(errorText(err, "Couldn't save the note"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {notes.length > 0 && (
        <ul className="space-y-1.5" aria-label={`Handoff notes for ${residentName}`}>
          {notes.map((n) => (
            <li key={n.id} className="flex gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5">
              <StickyNote className="size-3.5 mt-0.5 shrink-0 text-sky-700" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm break-words">{n.text}</p>
                <p className="text-xs text-muted-foreground">{n.by} · {format(new Date(n.at), "MMM d, h:mm a")}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {draft === null ? (
        <Button
          variant="ghost" size="sm" onClick={() => setDraft("")}
          className="no-print h-8 px-2 text-xs text-muted-foreground cursor-pointer max-md:h-11"
        >
          <MessageSquarePlus className="size-3.5 mr-1" />Add handoff note
        </Button>
      ) : (
        <form className="no-print flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Input
            value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_RESIDENT_NOTE} autoFocus
            placeholder="Watch for… / family visiting at 3" aria-label={`Handoff note for ${residentName}`} className="h-11 sm:h-9 flex-1"
          />
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="ghost" onClick={() => setDraft(null)} className="h-11 sm:h-9 cursor-pointer">Cancel</Button>
            <Button type="submit" disabled={busy || !draft.trim()} className="h-11 sm:h-9 cursor-pointer">{busy && <Spinner />}Save note</Button>
          </div>
        </form>
      )}
    </div>
  );
}
