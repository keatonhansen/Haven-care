import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CheckCircle2, NotebookPen, PenLine, Sparkles, Undo2, UserCheck } from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions.ts";
import { api } from "@/convex/_generated/api.js";
import type { HandoffReport } from "@/convex/handoff.ts";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { errorText, type Target } from "../_lib/target.ts";

/** Free-text notes from the outgoing shift. Claude can draft them from the shift report. */
export function NotesCard({ report, target, tzOffsetMinutes }: { report: HandoffReport; target: Target; tzOffsetMinutes: number }) {
  const save = useMutation(api.handoff.saveNotes);
  const draftHandoff = useAction(api.draftingAI.draftHandoff);
  const perms = usePermissions();
  const canDraft = perms.can("ai_assistant", "edit");
  const [draft, setDraft] = useState<string | null>(null);
  const [beforeClaude, setBeforeClaude] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const editing = draft !== null;

  const handleDraft = async () => {
    const rough = draft ?? report.notes.text;
    setDrafting(true);
    try {
      const { draft: text } = await draftHandoff({ ...target, tzOffsetMinutes, roughNotes: rough });
      setBeforeClaude(rough);
      setDraft(text);
      toast.success("Claude drafted the handoff. Read it over before saving.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't reach Claude. Please try again."));
    } finally {
      setDrafting(false);
    }
  };

  const close = () => { setDraft(null); setBeforeClaude(null); };

  const handleSave = async () => {
    if (draft === null) return;
    setBusy(true);
    try {
      await save({ ...target, notes: draft });
      close();
      toast.success("Notes saved for the next shift");
    } catch (err) {
      toast.error(errorText(err, "Couldn't save notes"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="py-4 gap-3 border-primary/30">
      <div className="px-4 flex items-center gap-2.5 flex-wrap">
        <div className="rounded-lg p-1.5 bg-primary/10"><NotebookPen className="w-4 h-4 text-primary" /></div>
        <h2 className="font-semibold flex-1">Notes from the outgoing shift</h2>
        {canDraft && (
          <Button variant="secondary" size="sm" onClick={handleDraft} disabled={drafting} className="no-print h-9 cursor-pointer">
            {drafting ? <Spinner /> : <Sparkles className="w-4 h-4 mr-1 text-primary" />}Draft with Claude
          </Button>
        )}
        {!editing && (
          <Button variant="ghost" size="sm" onClick={() => setDraft(report.notes.text)} className="no-print h-9 cursor-pointer">
            <PenLine className="w-4 h-4 mr-1" />{report.notes.text ? "Edit" : "Add notes"}
          </Button>
        )}
      </div>
      <CardContent className="px-4 space-y-2">
        {editing ? (
          <>
            {beforeClaude !== null && (
              <div className="rounded-lg bg-primary/5 border border-primary/20 px-3 py-2 text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="flex-1 min-w-40">Drafted by Claude from this shift's records and your notes. Check every detail before saving.</span>
                <Button variant="ghost" size="sm" className="h-7 cursor-pointer" onClick={() => { setDraft(beforeClaude); setBeforeClaude(null); }}>
                  <Undo2 className="w-3.5 h-3.5 mr-1" />Undo
                </Button>
              </div>
            )}
            <Textarea
              value={draft} onChange={(e) => setDraft(e.target.value)} rows={beforeClaude !== null ? 10 : 5} autoFocus maxLength={4000}
              placeholder="Mrs. Doe was tired after lunch, keep an eye on her. Apt 12 call light is sticking."
              className="text-base"
            />
            {canDraft && beforeClaude === null && (
              <p className="text-xs text-muted-foreground">Jot a few rough words, then tap Draft with Claude to turn them and the shift's records into a handoff.</p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close} className="h-11 cursor-pointer">Cancel</Button>
              <Button onClick={handleSave} disabled={busy || drafting} className="h-11 cursor-pointer">{busy && <Spinner />}Save notes</Button>
            </div>
          </>
        ) : report.notes.text ? (
          <>
            <p className="text-sm whitespace-pre-wrap break-words">{report.notes.text}</p>
            {report.notes.updatedAt && (
              <p className="text-xs text-muted-foreground">
                {report.notes.by ?? "Staff"} · {format(new Date(report.notes.updatedAt), "MMM d, h:mm a")}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No notes yet. Add anything the next shift should watch for.</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Incoming staff sign at the very end, after reading everything above. One signature per person. */
export function SignOffCard({ report, target }: { report: HandoffReport; target: Target }) {
  const acknowledge = useMutation(api.handoff.acknowledge);
  const [busy, setBusy] = useState(false);

  const handleAck = async () => {
    setBusy(true);
    try {
      await acknowledge(target);
      toast.success("Signed. Have a good shift.");
    } catch (err) {
      toast.error(errorText(err, "Couldn't sign the handoff"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card id="sign-off" tabIndex={-1} className="py-4 gap-3 scroll-mt-20 border-emerald-600/40 outline-none" aria-labelledby="sign-off-title">
      <div className="px-4 flex items-center gap-2.5">
        <div className="rounded-lg p-1.5 bg-emerald-50">
          <UserCheck className="w-4 h-4 text-emerald-700" />
        </div>
        <h2 id="sign-off-title" className="font-semibold flex-1">Sign-off</h2>
        <span className="text-sm text-muted-foreground tabular-nums">{report.acks.length} signed</span>
      </div>
      <CardContent className="px-4 space-y-3">
        {report.acks.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="no-signatures">Nobody has signed yet.</p>
        ) : (
          <ul className="space-y-1.5" data-testid="signatures">
            {report.acks.map((a) => (
              <li key={a.userId} className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-700 shrink-0" aria-hidden />
                <span className="break-words min-w-0">
                  Signed by <span className="font-medium">{a.name}</span> at {format(new Date(a.acknowledgedAt), "h:mm a 'on' MMM d, yyyy")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {report.acknowledgedByMe ? (
          <p className="no-print text-sm text-emerald-700 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />You signed this handoff
          </p>
        ) : (
          <>
            <p className="no-print text-xs text-muted-foreground">By signing you confirm you read the changes, the overdue list and the notes above.</p>
            <Button onClick={handleAck} disabled={busy} className="no-print w-full h-12 text-base cursor-pointer">
              {busy ? <Spinner /> : <UserCheck className="w-5 h-5 mr-1.5" />}I've read this handoff
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
