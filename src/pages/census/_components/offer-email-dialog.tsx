import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { format } from "date-fns";
import { Mail, Send } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

type Key = "prospect" | "family";
type Props = { entryId: Id<"waitlist_entries">; name: string; onClose: () => void };

/** Draft, preview and send the "apartment offered" email. Nothing is sent until staff press Send. */
export default function OfferEmailDialog({ entryId, name, onClose }: Props) {
  const data = useQuery(api.waitlistEmail.offerEmailDraft, { id: entryId });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Email {name} about the apartment</DialogTitle>
          <DialogDescription>Review the message, make any changes, then send.</DialogDescription>
        </DialogHeader>
        {data === undefined ? (
          <div className="space-y-3"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-48" /></div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">You don't have permission to email prospects.</p>
        ) : data.recipients.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Mail /></EmptyMedia>
              <EmptyTitle>No email address on file</EmptyTitle>
              <EmptyDescription>Add an email for {data.prospectName} or their family contact on their record, then come back.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Composer key={entryId} entryId={entryId} data={data} onDone={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Draft = NonNullable<FunctionReturnType<typeof api.waitlistEmail.offerEmailDraft>>;

function Composer({ entryId, data, onDone }: { entryId: Id<"waitlist_entries">; data: Draft; onDone: () => void }) {
  const send = useMutation(api.waitlistEmail.sendOfferEmail);
  const first = data.recipients[0];
  const [to, setTo] = useState<Set<Key>>(new Set([first.key]));
  const [subject, setSubject] = useState(first.draft.subject);
  const [body, setBody] = useState(first.draft.body);
  const [edited, setEdited] = useState(false);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);

  const toggle = (key: Key) => {
    const next = new Set(to);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setTo(next);
    // Until staff edit it, keep the greeting matched to the one person being emailed
    const only = data.recipients.find((r) => next.size === 1 && next.has(r.key));
    if (only && !edited) {
      setSubject(only.draft.subject);
      setBody(only.draft.body);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const n = await send({ id: entryId, to: [...to], subject, body });
      toast.success(`Email sent to ${n === 1 ? "1 person" : `${n} people`}. A copy is saved on their record.`);
      onDone();
    } catch (e) {
      toast.error(errorText(e, "Couldn't send the email"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {data.lastSentAt && (
        <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          Already emailed {data.lastSentTo} on {format(new Date(data.lastSentAt), "MMM d 'at' h:mm a")}. Sending again sends another copy.
        </p>
      )}
      {!data.senderReady && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          No sender email is set up yet. Add one in Settings before sending.
        </p>
      )}

      <div className="space-y-2">
        <Label>Send to</Label>
        <div className="space-y-1.5">
          {data.recipients.map((r) => (
            <label key={r.key} className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
              <Checkbox checked={to.has(r.key)} onCheckedChange={() => toggle(r.key)} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{r.email}</span>
              </span>
              <span className="text-xs text-muted-foreground shrink-0">{r.key === "family" ? "Family" : "Prospect"}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="offer-subject">Subject</Label>
        <Input id="offer-subject" value={subject} onChange={(e) => { setSubject(e.target.value); setEdited(true); }} />
      </div>

      <Tabs value={view} onValueChange={(v) => setView(v === "preview" ? "preview" : "edit")}>
        <TabsList>
          <TabsTrigger value="edit" className="cursor-pointer">Message</TabsTrigger>
          <TabsTrigger value="preview" className="cursor-pointer">Preview</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "edit" ? (
        <Textarea value={body} onChange={(e) => { setBody(e.target.value); setEdited(true); }} rows={12} className="text-sm leading-relaxed" aria-label="Message" />
      ) : (
        <EmailPreview subject={subject} body={body} communityName={data.communityName} />
      )}

      <DialogFooter>
        <Button variant="ghost" onClick={onDone} className="cursor-pointer">Not now</Button>
        <Button onClick={submit} disabled={busy || to.size === 0 || !subject.trim() || !body.trim() || !data.senderReady} className="cursor-pointer">
          {busy ? <Spinner /> : <Send className="size-4" />} Send email
        </Button>
      </DialogFooter>
    </div>
  );
}

/** How the email will look in the recipient's inbox. Light by design, like a real email. */
function EmailPreview({ subject, body, communityName }: { subject: string; body: string; communityName: string }) {
  const paragraphs = body.trim().split(/\n\s*\n/);
  return (
    <div className="rounded-lg border overflow-hidden">
      <div className="border-b bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{subject || "(no subject)"}</span>
      </div>
      <div className="bg-white p-4 text-[15px] text-[#1a1a2e]">
        <div className="mb-4 rounded-xl bg-[#2f4a8a] px-5 py-4">
          <p className="font-serif text-lg text-white">The Abbington</p>
          <p className="text-xs text-white/80">{communityName}</p>
        </div>
        {paragraphs.map((p, i) => (
          <p key={i} className="mb-3 whitespace-pre-line leading-relaxed">{p}</p>
        ))}
        <p className="mt-4 border-t border-[#eee] pt-3 text-center text-xs text-[#999]">
          You're receiving this because you're on the waiting list at {communityName}.
        </p>
      </div>
    </div>
  );
}
