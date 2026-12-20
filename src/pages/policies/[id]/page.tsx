import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { Link, useParams } from "react-router-dom";
import Markdown from "react-markdown";
import { toast } from "sonner";
import { Archive, ArrowLeft, CheckCircle2, Download, Pencil, Printer, RotateCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { ROLE_LABELS } from "@/convex/permissionsLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { dayLabel, errorText } from "@/pages/time-clock/_lib/format.ts";
import NotFound from "@/pages/NotFound.tsx";
import PolicyDialog from "../_components/policy-dialog.tsx";
import { labelOfKind } from "../_lib/kinds.ts";

function PolicyInner() {
  const { id = "" } = useParams();
  const { homeId } = useHomeCommunity();
  const p = useQuery(api.policies.get, { id, locationId: homeId ?? undefined });
  const acknowledge = useMutation(api.policies.acknowledge);
  const setArchived = useMutation(api.policies.setArchived);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  if (p === undefined) return <div className="p-6 max-w-3xl mx-auto space-y-3"><Skeleton className="h-10 w-80" /><Skeleton className="h-96" /></div>;
  if (p === null) return <NotFound />;

  const ack = async () => {
    setBusy(true);
    try { await acknowledge({ id: p._id, version: p.version }); toast.success("Acknowledged. Thank you."); }
    catch (err) { toast.error(errorText(err, "Couldn't save")); }
    finally { setBusy(false); }
  };
  const archive = async () => {
    try { await setArchived({ id: p._id, archived: !p.archived }); toast.success(p.archived ? "Restored" : "Retired"); }
    catch (err) { toast.error(errorText(err, "Couldn't change it")); }
  };
  const missing = p.roster.filter((r) => !r.acknowledgedAt);

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5">
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm" className="cursor-pointer"><Link to="/policies"><ArrowLeft className="w-4 h-4" />All policies</Link></Button>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => window.print()} className="cursor-pointer"><Printer className="w-4 h-4" />Print</Button>
        {p.canManage && <Button size="sm" variant="ghost" onClick={() => setEditing(true)} className="cursor-pointer"><Pencil className="w-4 h-4" />Edit</Button>}
        {p.canManage && <Button size="sm" variant="ghost" onClick={archive} className="cursor-pointer">{p.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}{p.archived ? "Restore" : "Retire"}</Button>}
      </div>

      <article className="print-area rounded-2xl border bg-card p-5 sm:p-8 space-y-4 print:border-0 print:text-black">
        <header className="space-y-1 border-b pb-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{labelOfKind(p.kind)} · {p.category}{p.number && ` · ${p.number}`}</p>
          <h1 className="text-2xl font-bold">{p.title}</h1>
          <p className="text-sm text-muted-foreground">
            Version {p.version} · effective {dayLabel(p.effectiveDate)} · updated by {p.updatedByName}
            {p.audience.length > 0 && ` · for ${p.audience.map((r) => ROLE_LABELS[r]).join(", ")}`}
          </p>
          {p.changeNote && p.version > 1 && <p className="text-sm"><span className="font-medium">What changed:</span> {p.changeNote}</p>}
          {p.archived && <Badge variant="secondary">Retired</Badge>}
        </header>
        {p.body && <div className="prose prose-sm max-w-none dark:prose-invert"><Markdown>{p.body}</Markdown></div>}
        {p.fileUrl && (
          <a href={p.fileUrl} target="_blank" rel="noreferrer" className="no-print inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted cursor-pointer">
            <Download className="w-4 h-4" />{p.fileName ?? "Open document"}
          </a>
        )}
      </article>

      {p.forMe && !p.archived && (
        <div className="no-print sticky bottom-4 rounded-xl border bg-card shadow-sm p-4 flex flex-wrap items-center gap-3">
          {p.myAckAt ? (
            <p className="flex-1 text-sm flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" />You acknowledged version {p.version} on {dayLabel(p.myAckAt.slice(0, 10))}.</p>
          ) : (
            <>
              <p className="flex-1 min-w-52 text-sm">I have read and understand this {labelOfKind(p.kind).toLowerCase()} and agree to follow it.</p>
              <Button onClick={ack} disabled={busy} className="cursor-pointer">I acknowledge</Button>
            </>
          )}
        </div>
      )}

      {p.canManage && p.requiresAck && (
        <section className="no-print space-y-2">
          <h2 className="text-sm font-semibold">Acknowledgments for version {p.version} · {p.roster.length - missing.length}/{p.roster.length}</h2>
          {p.roster.length === 0 ? <p className="text-sm text-muted-foreground">No active staff are in this policy's audience.</p> : (
            <div className="rounded-xl border divide-y">
              {p.roster.map((r) => (
                <div key={r.userId} className="px-3 py-2 flex items-center gap-2 text-sm">
                  <span className="flex-1">{r.name}{r.role && <span className="text-muted-foreground"> · {ROLE_LABELS[r.role]}</span>}</span>
                  {r.acknowledgedAt
                    ? <span className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />{dayLabel(r.acknowledgedAt.slice(0, 10))}</span>
                    : <span className="text-xs text-amber-700">Not yet</span>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {editing && (
        <PolicyDialog locationId={homeId ?? undefined} isCorporate={false} onClose={() => setEditing(false)}
          existing={{ _id: p._id, kind: p.kind, category: p.category, number: p.number, title: p.title, body: p.body, fileName: p.fileName,
            effectiveDate: p.effectiveDate, requiresAck: p.requiresAck, audience: p.audience, companyWide: p.companyWide }} />
      )}
    </div>
  );
}

export default function PolicyPage() {
  return (
    <>
      <AuthLoading><div className="p-6"><Skeleton className="h-40 w-full" /></div></AuthLoading>
      <Unauthenticated><div className="p-6"><SignInButton /></div></Unauthenticated>
      <Authenticated><PolicyInner /></Authenticated>
    </>
  );
}
