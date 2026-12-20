import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { format } from "date-fns";
import { BookHeart, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LIMITS, SECTIONS, SECTION_LABELS, type SectionKey } from "@/convex/lifeStoryLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const STATUS_BADGE = {
  pending: { label: "Waiting for staff", variant: "secondary" },
  approved: { label: "Added", variant: "default" },
  declined: { label: "Not added", variant: "outline" },
} as const;

/** Family reads the approved story and shares memories and preferences for staff to review. */
export default function FamilyLifeStory({ leadId, firstName }: { leadId: Id<"leads">; firstName: string }) {
  const view = useQuery(api.lifeStory.familyView, { leadId });
  const suggest = useMutation(api.lifeStory.familySuggest);
  const withdraw = useMutation(api.lifeStory.familyWithdraw);
  const [section, setSection] = useState<SectionKey>("whatMatters");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  if (view === undefined) return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  if (view === null) return <p className="text-sm text-muted-foreground">The life story isn't available for your account.</p>;

  const filled = SECTIONS.filter((s) => view.sections[s.key]);

  const send = async () => {
    setSending(true);
    try {
      await suggest({ leadId, section, text });
      setText("");
      toast.success("Thank you! Staff will review it and add it to the story.");
    } catch (e) {
      toast.error(errorText(e, "Couldn't send your note"));
    } finally {
      setSending(false);
    }
  };

  const remove = async (id: Id<"life_story_suggestions">) => {
    try {
      await withdraw({ id });
      toast.success("Note removed");
    } catch (e) {
      toast.error(errorText(e, "Couldn't remove the note"));
    }
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Help our team get to know {view.preferredName ?? firstName}. Share memories, routines and what makes them feel at home.
      </p>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-sm">Share something</CardTitle></CardHeader>
        <CardContent className="px-4 space-y-3">
          <div className="space-y-1.5">
            <Label>Topic</Label>
            <Select value={section} onValueChange={(v) => { const match = SECTIONS.find((s) => s.key === v); if (match) setSection(match.key); }}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SECTIONS.map((s) => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{SECTIONS.find((s) => s.key === section)?.hint}</p>
          </div>
          <Textarea rows={4} value={text} maxLength={LIMITS.suggestion} onChange={(e) => setText(e.target.value)}
            placeholder="Mom always has coffee with cream before anything else in the morning." />
          <div className="flex justify-end">
            <Button size="sm" onClick={send} disabled={sending || !text.trim()} className="cursor-pointer">
              <Send className="w-3.5 h-3.5" /> {sending ? "Sending..." : "Send to staff"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {view.mine.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your notes</h4>
          {view.mine.map((m) => {
            const badge = STATUS_BADGE[m.status];
            return (
              <div key={m._id} className="rounded-lg border bg-card p-3 space-y-1">
                <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  <span>{SECTION_LABELS[m.section]} · {format(new Date(m._creationTime), "MMM d")}</span>
                  {m.status === "pending" && (
                    <Button size="sm" variant="ghost" className="ml-auto h-7 cursor-pointer" onClick={() => remove(m._id)}>
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </Button>
                  )}
                </div>
                <p className="text-sm whitespace-pre-wrap break-words">{m.text}</p>
                {m.reviewNote && <p className="text-xs text-muted-foreground">Staff: {m.reviewNote}</p>}
              </div>
            );
          })}
        </section>
      )}

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{firstName}'s story so far</h4>
        {filled.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            <BookHeart className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Nothing written yet. Your notes will appear here once staff add them.</p>
          </div>
        ) : filled.map((s) => (
          <div key={s.key} className="rounded-lg border bg-card p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.label}</p>
            <p className="text-sm whitespace-pre-wrap break-words mt-1">{view.sections[s.key]}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
