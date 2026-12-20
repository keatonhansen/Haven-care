import { useState } from "react";
import { useMutation } from "convex/react";
import { format } from "date-fns";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { LIMITS, SECTION_LABELS } from "@/convex/lifeStoryLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import type { PendingSuggestion } from "./life-story-lib.ts";

/** Family notes waiting for staff. Staff can tidy the wording before it goes into the story. */
export default function SuggestionQueue({ pending }: { pending: PendingSuggestion[] }) {
  if (pending.length === 0) return null;
  return (
    <Card className="border-primary/40 bg-primary/5">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">From the family · {pending.length} waiting for review</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {pending.map((s) => <SuggestionRow key={s._id} s={s} />)}
      </CardContent>
    </Card>
  );
}

function SuggestionRow({ s }: { s: PendingSuggestion }) {
  const approve = useMutation(api.lifeStory.approve);
  const decline = useMutation(api.lifeStory.decline);
  const [text, setText] = useState(s.text);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok: string, fallback: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border bg-card p-3 space-y-2">
      <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
        <Badge variant="secondary">{SECTION_LABELS[s.section]}</Badge>
        <span className="font-medium text-foreground">{s.submitterName}</span>
        {s.relationship && <span>({s.relationship})</span>}
        <span>· {format(new Date(s._creationTime), "MMM d, h:mm a")}</span>
      </div>
      <Textarea rows={3} value={text} maxLength={LIMITS.suggestion} onChange={(e) => setText(e.target.value)} className="text-sm" />
      {declining ? (
        <div className="flex gap-2 flex-wrap">
          <Input value={note} maxLength={LIMITS.reviewNote} onChange={(e) => setNote(e.target.value)}
            placeholder="Reason the family will see (optional)" className="h-8 text-sm flex-1 min-w-48" />
          <Button size="sm" variant="ghost" onClick={() => setDeclining(false)} className="cursor-pointer">Back</Button>
          <Button size="sm" variant="destructive" disabled={busy} className="cursor-pointer"
            onClick={() => run(() => decline({ id: s._id, note }), "Note declined", "Couldn't decline this note")}>
            Decline
          </Button>
        </div>
      ) : (
        <div className="flex gap-2 justify-end">
          <Button size="sm" variant="ghost" onClick={() => setDeclining(true)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" /> Decline
          </Button>
          <Button size="sm" disabled={busy || !text.trim()} className="cursor-pointer"
            onClick={() => run(() => approve({ id: s._id, text }), "Added to the life story", "Couldn't approve this note")}>
            <Check className="w-3.5 h-3.5" /> Approve and add
          </Button>
        </div>
      )}
    </div>
  );
}
