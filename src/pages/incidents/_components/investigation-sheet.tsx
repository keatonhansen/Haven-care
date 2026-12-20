import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { format } from "date-fns";
import { CheckCircle2, Circle, Lock, Pencil, Phone, ShieldCheck, Stethoscope, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { ROOT_CAUSE_CATEGORIES } from "@/convex/incidentLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { TYPE_LABELS } from "../page.tsx";
import { SeverityBadge } from "./incident-badges.tsx";
import InvestigationLog from "./investigation-log.tsx";

function errorMessage(err: unknown, fallback: string) {
  if (err instanceof ConvexError) return (err.data as { message?: string }).message ?? fallback;
  return fallback;
}

async function run(fn: () => Promise<unknown>, success: string, failure: string) {
  try {
    await fn();
    toast.success(success);
    return true;
  } catch (err) {
    toast.error(errorMessage(err, failure));
    return false;
  }
}

// `datetime-local` works in local time; store UTC ISO
function nowLocalInput() {
  return format(new Date(), "yyyy-MM-dd'T'HH:mm");
}

function StepHeader({ n, title, done }: { n: number; title: string; done: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {done ? (
        <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
      ) : (
        <span className="w-5 h-5 rounded-full border-2 border-muted-foreground/40 text-[11px] font-semibold flex items-center justify-center text-muted-foreground">{n}</span>
      )}
      <h3 className="font-semibold text-sm">{title}</h3>
    </div>
  );
}

function NotificationRow({
  incidentId, who, at, note, locked,
}: { incidentId: Id<"incidents">; who: "family" | "physician"; at?: string; note?: string; locked: boolean }) {
  const record = useMutation(api.incidentInvestigations.recordNotification);
  const clear = useMutation(api.incidentInvestigations.clearNotification);
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState(nowLocalInput);
  const [text, setText] = useState(note ?? "");
  const Icon = who === "family" ? Users : Stethoscope;
  const title = who === "family" ? "Family / responsible party" : "Physician";

  const save = async () => {
    const ok = await run(
      () => record({ id: incidentId, who, notifiedAt: new Date(when).toISOString(), note: text }),
      `${who === "family" ? "Family" : "Physician"} notification recorded`,
      "Couldn't save notification",
    );
    if (ok) setEditing(false);
  };

  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Icon className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium">{title}</p>
            {at ? (
              <p className="text-xs text-muted-foreground">
                Notified {format(new Date(at), "MMM d, yyyy 'at' h:mm a")}
                {note ? ` · ${note}` : ""}
              </p>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-400">Not recorded yet</p>
            )}
          </div>
        </div>
        {!locked && !editing && (
          at ? (
            <Button size="sm" variant="ghost" className="cursor-pointer h-8" onClick={() => run(() => clear({ id: incidentId, who }), "Notification cleared", "Couldn't clear")}>
              Clear
            </Button>
          ) : (
            <Button size="sm" variant="secondary" className="cursor-pointer h-8" onClick={() => setEditing(true)}>
              <Phone className="w-3.5 h-3.5 mr-1" />Record
            </Button>
          )
        )}
      </div>
      {editing && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">When</Label>
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Who and how</Label>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={who === "family" ? "Daughter Jane, by phone" : "Dr. Smith, fax sent"} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" className="cursor-pointer" disabled={!when} onClick={save}>Save</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function RootCauseSection({
  incidentId, category, rootCause, locked,
}: { incidentId: Id<"incidents">; category?: string; rootCause?: string; locked: boolean }) {
  const save = useMutation(api.incidentInvestigations.setRootCause);
  const [editing, setEditing] = useState(!rootCause && !locked);
  const [cat, setCat] = useState(category ?? "none");
  const [text, setText] = useState(rootCause ?? "");

  if (!editing) {
    return (
      <div className="rounded-lg border p-3 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {category && category in ROOT_CAUSE_CATEGORIES && (
              <Badge variant="secondary" className="text-xs mb-1">{ROOT_CAUSE_CATEGORIES[category as keyof typeof ROOT_CAUSE_CATEGORIES]}</Badge>
            )}
            <p className="text-sm whitespace-pre-wrap break-words">{rootCause}</p>
          </div>
          {!locked && (
            <Button size="icon" variant="ghost" className="cursor-pointer h-8 w-8 shrink-0" aria-label="Edit root cause" onClick={() => setEditing(true)}>
              <Pencil className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Select value={cat} onValueChange={setCat}>
        <SelectTrigger><SelectValue placeholder="Contributing factor" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Choose a contributing factor</SelectItem>
          {Object.entries(ROOT_CAUSE_CATEGORIES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
      <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Why did this happen? e.g. Resident got up without walker to use the bathroom at night; call light was out of reach." />
      <div className="flex justify-end gap-2">
        {rootCause && <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => setEditing(false)}>Cancel</Button>}
        <Button
          size="sm"
          className="cursor-pointer"
          disabled={!text.trim()}
          onClick={async () => {
            const ok = await run(
              () => save({ id: incidentId, category: cat === "none" ? undefined : cat, rootCause: text }),
              "Root cause saved",
              "Couldn't save root cause",
            );
            if (ok) setEditing(false);
          }}
        >
          Save root cause
        </Button>
      </div>
    </div>
  );
}

type ActionRow = {
  _id: Id<"incidentActions">;
  description: string;
  ownerName: string | null;
  dueDate?: string;
  done: boolean;
  overdue: boolean;
};

function ActionsSection({
  incidentId, actions, staff, locked,
}: { incidentId: Id<"incidents">; actions: ActionRow[]; staff: { _id: Id<"users">; name: string }[]; locked: boolean }) {
  const add = useMutation(api.incidentInvestigations.addAction);
  const toggle = useMutation(api.incidentInvestigations.toggleAction);
  const remove = useMutation(api.incidentInvestigations.removeAction);
  const [desc, setDesc] = useState("");
  const [owner, setOwner] = useState("none");
  const [due, setDue] = useState("");

  const submit = async () => {
    const ok = await run(
      () => add({ incidentId, description: desc, ownerId: owner === "none" ? undefined : (owner as Id<"users">), dueDate: due || undefined }),
      "Action added",
      "Couldn't add action",
    );
    if (ok) { setDesc(""); setOwner("none"); setDue(""); }
  };

  return (
    <div className="space-y-2">
      {actions.length === 0 && <p className="text-xs text-muted-foreground">No corrective actions yet.</p>}
      {actions.map((a) => (
        <div key={a._id} className={cn("flex items-start gap-3 rounded-lg border p-3", a.overdue && "border-red-300 dark:border-red-800")}>
          <button
            type="button"
            disabled={locked}
            aria-label={a.done ? "Mark not done" : "Mark done"}
            className="mt-0.5 cursor-pointer disabled:cursor-default"
            onClick={() => run(() => toggle({ id: a._id, done: !a.done }), a.done ? "Action reopened" : "Action completed", "Couldn't update action")}
          >
            {a.done ? <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" /> : <Circle className="w-5 h-5 text-muted-foreground" />}
          </button>
          <div className="flex-1 min-w-0">
            <p className={cn("text-sm break-words", a.done && "line-through text-muted-foreground")}>{a.description}</p>
            <p className="text-xs text-muted-foreground">
              {a.ownerName ?? "No owner"}
              {a.dueDate && (
                <span className={cn(a.overdue && "text-red-700 dark:text-red-400 font-medium")}>
                  {" · "}{a.overdue ? "Overdue, was due " : "Due "}{format(new Date(`${a.dueDate}T00:00`), "MMM d")}
                </span>
              )}
            </p>
          </div>
          {!locked && (
            <Button size="icon" variant="ghost" className="cursor-pointer h-8 w-8 shrink-0" aria-label="Remove action" onClick={() => run(() => remove({ id: a._id }), "Action removed", "Couldn't remove")}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      ))}
      {!locked && (
        <div className="rounded-lg bg-muted/50 p-3 space-y-2">
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Move call light within reach and add a night motion sensor" />
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
            <Select value={owner} onValueChange={setOwner}>
              <SelectTrigger><SelectValue placeholder="Owner" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No owner</SelectItem>
                {staff.map((s) => <SelectItem key={s._id} value={s._id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
            <Button className="cursor-pointer" disabled={!desc.trim()} onClick={submit}>Add</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SignOffSection({
  incidentId, signedOffAt, signedOffByName, signOffNote, blockers, canSignOff,
}: {
  incidentId: Id<"incidents">; signedOffAt?: string; signedOffByName: string | null; signOffNote?: string; blockers: string[]; canSignOff: boolean;
}) {
  const signOff = useMutation(api.incidentInvestigations.signOff);
  const reopen = useMutation(api.incidentInvestigations.reopen);
  const [note, setNote] = useState("");

  if (signedOffAt) {
    return (
      <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3 space-y-2">
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 mt-0.5 text-emerald-700 dark:text-emerald-400" />
          <div>
            <p className="text-sm font-medium">Signed off by {signedOffByName ?? "director"}</p>
            <p className="text-xs text-muted-foreground">{format(new Date(signedOffAt), "MMM d, yyyy 'at' h:mm a")}</p>
            {signOffNote && <p className="text-sm pt-1 break-words">{signOffNote}</p>}
          </div>
        </div>
        {canSignOff && (
          <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => run(() => reopen({ id: incidentId }), "Investigation reopened", "Couldn't reopen")}>
            Reopen investigation
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {blockers.length > 0 && (
        <ul className="text-xs text-muted-foreground space-y-1">
          {blockers.map((b) => <li key={b} className="flex gap-1.5"><Circle className="w-3 h-3 mt-0.5 shrink-0" />{b}</li>)}
        </ul>
      )}
      {canSignOff ? (
        <>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Director's closing note (optional)" disabled={blockers.length > 0} />
          <Button
            className="w-full cursor-pointer"
            disabled={blockers.length > 0}
            onClick={() => run(() => signOff({ id: incidentId, note }), "Investigation signed off and closed", "Couldn't sign off")}
          >
            <ShieldCheck className="w-4 h-4 mr-2" />Sign off and close
          </Button>
        </>
      ) : (
        <p className="text-xs text-muted-foreground flex gap-1.5"><Lock className="w-3.5 h-3.5 mt-0.5" />A director (admin or nursing) signs off once every step is done.</p>
      )}
    </div>
  );
}

export default function InvestigationSheet({
  incidentId, onClose, onEditReport,
}: { incidentId: Id<"incidents"> | null; onClose: () => void; onEditReport: () => void }) {
  const data = useQuery(api.incidentInvestigations.get, incidentId ? { id: incidentId } : "skip");

  return (
    <Sheet open={!!incidentId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto p-0">
        {!data ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-8 w-48" />
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
          </div>
        ) : (
          <InvestigationBody key={data.incident._id} data={data} onEditReport={onEditReport} />
        )}
      </SheetContent>
    </Sheet>
  );
}

type Data = FunctionReturnType<typeof api.incidentInvestigations.get>;

function InvestigationBody({ data, onEditReport }: { data: Data; onEditReport: () => void }) {
  const { incident, actions, staffOptions, progress, blockers, canSignOff, signedOffByName } = data;
  const locked = !!incident.signedOffAt;
  const facilityWide = !incident.leadId;

  return (
    <>
      <SheetHeader className="p-6 pb-4 border-b space-y-2 text-left">
        <div className="flex items-center gap-2 flex-wrap">
          <SheetTitle>{TYPE_LABELS[incident.incidentType]} investigation</SheetTitle>
          <SeverityBadge severity={incident.severity} />
        </div>
        <SheetDescription>
          {incident.residentName ?? "Facility-wide"} · {format(new Date(`${incident.incidentDate}T00:00`), "MMM d, yyyy")}
          {incident.incidentTime ? ` at ${incident.incidentTime}` : ""}
          {incident.location ? ` · ${incident.location}` : ""}
        </SheetDescription>
        <p className="text-sm text-foreground/80 line-clamp-3">{incident.description}</p>
        <div className="flex items-center gap-3 pt-1">
          <Progress value={(progress.completed / progress.total) * 100} className="h-2 flex-1" />
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">{progress.completed} of {progress.total} steps</span>
        </div>
        {!locked && (
          <Button size="sm" variant="ghost" className="cursor-pointer self-start -ml-2" onClick={onEditReport}>
            <Pencil className="w-3.5 h-3.5 mr-1" />Edit original report
          </Button>
        )}
      </SheetHeader>

      <div className="p-6 space-y-6">
        <section className="space-y-3">
          <StepHeader n={1} title="Notifications" done={progress.steps.notifications} />
          {facilityWide ? (
            <p className="text-xs text-muted-foreground">No resident involved, so no family or physician call is needed.</p>
          ) : (
            <div className="space-y-2">
              <NotificationRow key={`f-${incident.familyNotifiedAt ?? ""}`} incidentId={incident._id} who="family" at={incident.familyNotifiedAt} note={incident.familyNotifiedNote} locked={locked} />
              <NotificationRow key={`p-${incident.physicianNotifiedAt ?? ""}`} incidentId={incident._id} who="physician" at={incident.physicianNotifiedAt} note={incident.physicianNotifiedNote} locked={locked} />
            </div>
          )}
        </section>

        <section className="space-y-3">
          <StepHeader n={2} title="Root cause" done={progress.steps.root_cause} />
          <RootCauseSection incidentId={incident._id} category={incident.rootCauseCategory} rootCause={incident.rootCause} locked={locked} />
        </section>

        <section className="space-y-3">
          <StepHeader n={3} title="Corrective actions" done={progress.steps.actions} />
          <ActionsSection incidentId={incident._id} actions={actions} staff={staffOptions} locked={locked} />
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Investigation log</h3>
          <InvestigationLog incident={incident} notes={data.notes} locked={locked} />
        </section>

        <section className="space-y-3">
          <StepHeader n={4} title="Director sign-off" done={progress.steps.sign_off} />
          <SignOffSection
            incidentId={incident._id}
            signedOffAt={incident.signedOffAt}
            signedOffByName={signedOffByName}
            signOffNote={incident.signOffNote}
            blockers={blockers}
            canSignOff={canSignOff}
          />
        </section>
      </div>
    </>
  );
}
