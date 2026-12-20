import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { format } from "date-fns";
import { ArrowLeftRight, History, Mail, MessageSquare, MoveRight, Navigation, PhoneCall, ShieldCheck, StickyNote } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import type { MoveEvent } from "@/convex/residentHistory.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import ClaudePolishButton from "@/components/claude-polish-button.tsx";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { useDirtyFlag } from "../_lib/unsaved-context.ts";

const ACTIVITY_ICONS: Record<string, React.ElementType> = {
  note: MessageSquare, call: PhoneCall, tour: Navigation, email: Mail, stage_change: MoveRight,
};

// Dates without a time are calendar days; parse them as local so they don't shift a day
const when = (at: string) => (at.length === 10 ? format(new Date(`${at}T00:00:00`), "MMM d, yyyy") : format(new Date(at), "MMM d, yyyy h:mm a"));

function ListSkeleton() {
  return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
}

function Timeline<T extends { key: string }>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }) {
  return <ol className="divide-y">{items.map((i) => <li key={i.key} className="flex min-h-11 gap-3 py-2.5">{render(i)}</li>)}</ol>;
}

/** Log a note, call, tour or email, and see everything logged so far. */
export function ActivitySection({ lead }: { lead: Doc<"leads"> }) {
  const activities = useQuery(api.leads.getActivities, { leadId: lead._id });
  const addActivity = useMutation(api.leads.addActivity);
  const [type, setType] = useState<"note" | "call" | "tour" | "email">("note");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  useDirtyFlag("activity-draft", text.trim().length > 0);

  const add = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try {
      await addActivity({ leadId: lead._id, type, content: text.trim() });
      setText("");
      toast.success("Activity added");
    } catch {
      toast.error("Failed to add activity");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Log activity</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Activity type">
            {(["note", "call", "tour", "email"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={type === t}
                onClick={() => setType(t)}
                className={cn(
                  "min-h-9 flex-1 cursor-pointer rounded-md border text-xs font-medium capitalize transition-colors max-md:min-h-11",
                  type === t ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent",
                )}
              >
                {t}
              </button>
            ))}
          </div>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={`Add a ${type}...`} rows={3} aria-label="Activity details" />
          <div className="flex items-center justify-between gap-2">
            {type === "note" ? <ClaudePolishButton text={text} onResult={setText} locationId={lead.locationId} /> : <span />}
            <Button size="sm" onClick={add} disabled={saving || !text.trim()} className="cursor-pointer">
              {saving ? "Saving..." : "Log activity"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Activity history</CardTitle></CardHeader>
        <CardContent>
          {activities === undefined ? (
            <ListSkeleton />
          ) : activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">No activity yet.</p>
          ) : (
            <Timeline
              items={activities.map((a) => ({ ...a, key: a._id }))}
              render={(a) => {
                const Icon = ACTIVITY_ICONS[a.type] ?? MessageSquare;
                return (
                  <>
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"><Icon className="size-3.5 text-muted-foreground" aria-hidden /></span>
                    <div className="min-w-0">
                      <p className="text-xs capitalize text-muted-foreground">{a.type.replace("_", " ")} · {format(new Date(a._creationTime), "MMM d, yyyy h:mm a")}</p>
                      <p className="text-sm whitespace-pre-wrap break-words">{a.content}</p>
                    </div>
                  </>
                );
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Short notes the outgoing shift left about this resident on the Shift Handoff (care staff only). */
export function HandoffNotesSection({ leadId }: { leadId: Id<"leads"> }) {
  const notes = useQuery(api.handoff.notesForResident, { leadId });
  // null: this viewer doesn't use the shift handoff, so the card isn't shown at all
  if (notes === null) return null;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><StickyNote className="size-4" /> Shift handoff notes</CardTitle></CardHeader>
      <CardContent>
        {notes === undefined ? (
          <ListSkeleton />
        ) : notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No handoff notes yet. Staff add them on the Shift Handoff page.</p>
        ) : (
          <Timeline
            items={notes.map((n) => ({ ...n, key: n.id }))}
            render={(n) => (
              <div className="min-w-0">
                <p className="text-sm whitespace-pre-wrap break-words">{n.text}</p>
                <p className="text-xs text-muted-foreground">
                  {n.by} · {format(new Date(n.at), "MMM d, yyyy h:mm a")} · {n.shift.charAt(0).toUpperCase()}{n.shift.slice(1)} shift handoff
                </p>
              </div>
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}

const MOVE_ICON: Record<MoveEvent["kind"], React.ElementType> = { stage: MoveRight, room: ArrowLeftRight, move_in: MoveRight, move_out: MoveRight };

/** Pipeline stages, room changes and move dates. */
export function MovesSection({ leadId }: { leadId: Id<"leads"> }) {
  const moves = useQuery(api.residentHistory.moves, { leadId });
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><ArrowLeftRight className="size-4" /> Moves &amp; stage changes</CardTitle></CardHeader>
      <CardContent>
        {moves === undefined ? (
          <ListSkeleton />
        ) : !moves || moves.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><ArrowLeftRight /></EmptyMedia>
              <EmptyTitle>No moves recorded</EmptyTitle>
              <EmptyDescription>Stage changes and room changes will appear here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Timeline
            items={moves}
            render={(m) => {
              const Icon = MOVE_ICON[m.kind];
              return (
                <>
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"><Icon className="size-3.5 text-muted-foreground" aria-hidden /></span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{m.text}</p>
                    <p className="text-xs text-muted-foreground">{when(m.at)}{m.by ? ` · ${m.by}` : ""}</p>
                  </div>
                </>
              );
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

/** Every recorded change to this resident (admin and corporate, like the Audit Log page). */
export function AuditSection({ leadId }: { leadId: Id<"leads"> }) {
  const logs = useQuery(api.auditLog.listForLead, { leadId });
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="size-4" /> Audit log <span className="font-normal text-muted-foreground">(latest 100)</span></CardTitle></CardHeader>
      <CardContent>
        {logs === undefined ? (
          <ListSkeleton />
        ) : logs.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><History /></EmptyMedia>
              <EmptyTitle>No changes logged</EmptyTitle>
              <EmptyDescription>Edits to this resident's record will be listed here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Timeline
            items={logs.map((l) => ({ ...l, key: l._id }))}
            render={(l) => (
              <div className="min-w-0">
                <p className="text-sm break-words">{l.description}</p>
                <p className="text-xs text-muted-foreground">{format(new Date(l._creationTime), "MMM d, yyyy h:mm a")} · {l.userName ?? "System"}</p>
              </div>
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}
