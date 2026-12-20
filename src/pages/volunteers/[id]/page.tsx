import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { ArrowLeft, Clock, Mail, MoreHorizontal, Pencil, Phone, Plus, ShieldCheck, Trash2, UserRoundX } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { CHECK_LABELS, INTEREST_LABELS, STATUS_LABELS, checkIsCurrent, hoursText, type Interest } from "@/convex/volunteersLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { errorText, todayLocal } from "@/pages/time-clock/_lib/format.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import CheckDialog from "../_components/check-dialog.tsx";
import HoursDialog from "../_components/hours-dialog.tsx";
import ProfileDialog from "../_components/profile-dialog.tsx";
import { CHECK_BADGE } from "../_lib/format.ts";

type Modal = "edit" | "check" | "hours" | null;

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm break-words">{value || "—"}</p>
    </div>
  );
}

function VolunteerInner({ id }: { id: string }) {
  const [today] = useState(todayLocal);
  const data = useQuery(api.volunteers.detail, { id, today });
  const setStatus = useMutation(api.volunteers.setStatus);
  const removeHours = useMutation(api.volunteers.removeHours);
  const remove = useMutation(api.volunteers.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const navigate = useNavigate();
  const [modal, setModal] = useState<Modal>(null);

  if (data === undefined) return <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (data === null) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <Empty>
          <EmptyHeader><EmptyMedia variant="icon"><UserRoundX /></EmptyMedia><EmptyTitle>Volunteer not found</EmptyTitle><EmptyDescription>They may have been removed, or they're at a community you can't see.</EmptyDescription></EmptyHeader>
          <EmptyContent><Button asChild size="sm"><Link to="/volunteers">Back to volunteers</Link></Button></EmptyContent>
        </Empty>
      </div>
    );
  }

  const { volunteer: v, hours, canManage } = data;
  const checkOk = checkIsCurrent(v.check);

  const run = async (p: Promise<unknown>, ok: string) => {
    try {
      await p;
      toast.success(ok);
    } catch (e) {
      toast.error(errorText(e, "Something went wrong"));
    }
  };

  const onRemoveHours = async (hoursId: Id<"volunteer_hours">, label: string) => {
    if (await confirm({ title: "Remove these hours?", description: label, confirmLabel: "Remove", destructive: true })) await run(removeHours({ hoursId }), "Hours removed");
  };
  const onDelete = async () => {
    if (!(await confirm({ title: `Delete ${v.name}?`, description: "This removes their profile for good. Use this for sign-ups that didn't go anywhere.", confirmLabel: "Delete", destructive: true }))) return;
    try {
      await remove({ id: v._id });
      toast.success("Volunteer deleted");
      navigate("/volunteers");
    } catch (e) {
      toast.error(errorText(e, "Couldn't delete"));
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      <Link to="/volunteers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground cursor-pointer"><ArrowLeft className="size-4" />Volunteers</Link>

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1.5">
          <h1 className="text-2xl font-bold truncate">{v.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={v.status === "active" ? "default" : "secondary"}>{STATUS_LABELS[v.status]}</Badge>
            <Badge className={CHECK_BADGE[v.check]}>Check: {CHECK_LABELS[v.check]}</Badge>
            {v.source === "website" && <span className="text-xs text-muted-foreground">Signed up on the website {dateLabel(v.createdAt.slice(0, 10))}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {v.status !== "applied" && <Button onClick={() => setModal("hours")} className="cursor-pointer"><Plus className="size-4" />Log hours</Button>}
          {canManage && v.status !== "active" && (
            <Button
              variant={v.status === "applied" ? "default" : "secondary"}
              disabled={!checkOk}
              title={checkOk ? undefined : "Record a cleared background check first"}
              onClick={() => run(setStatus({ id: v._id, status: "active", today }), `${v.name} is now active`)}
              className="cursor-pointer"
            >Make active</Button>
          )}
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More" className="cursor-pointer"><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setModal("edit")} className="cursor-pointer"><Pencil className="size-4" />Edit profile</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setModal("check")} className="cursor-pointer"><ShieldCheck className="size-4" />Update background check</DropdownMenuItem>
                {v.status === "active" && (
                  <DropdownMenuItem onClick={() => run(setStatus({ id: v._id, status: "inactive", today }), `${v.name} marked inactive`)} className="cursor-pointer"><UserRoundX className="size-4" />Mark inactive</DropdownMenuItem>
                )}
                {hours.length === 0 && <DropdownMenuItem onClick={onDelete} className="cursor-pointer text-destructive focus:text-destructive"><Trash2 className="size-4" />Delete</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {v.status === "applied" && canManage && !checkOk && (
        <div className="rounded-xl border bg-muted/40 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-52">Next step: run their background check. Once it clears, you can make them active and start logging hours.</span>
          <Button size="sm" onClick={() => setModal("check")} className="cursor-pointer"><ShieldCheck className="size-4" />Update check</Button>
        </div>
      )}
      {v.status === "active" && !checkOk && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 px-4 py-3 text-sm">
          Their background check has expired. Renew it before their next visit with residents.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 min-w-0">
              <p className="text-xs text-muted-foreground">Contact</p>
              {v.email && <a href={`mailto:${v.email}`} className="flex items-center gap-1.5 text-sm hover:underline truncate cursor-pointer"><Mail className="size-3.5 shrink-0" />{v.email}</a>}
              {v.phone && <a href={`tel:${v.phone}`} className="flex items-center gap-1.5 text-sm hover:underline cursor-pointer"><Phone className="size-3.5 shrink-0" />{v.phone}</a>}
              {!v.email && !v.phone && <p className="text-sm">—</p>}
            </div>
            <Field label="Availability" value={v.availability} />
            <div className="sm:col-span-2 min-w-0">
              <p className="text-xs text-muted-foreground mb-1">Interests</p>
              <div className="flex flex-wrap gap-1.5">
                {v.interests.length ? v.interests.map((i) => <Badge key={i} variant="secondary">{INTEREST_LABELS[i as Interest] ?? i}</Badge>) : <span className="text-sm">—</span>}
              </div>
            </div>
            <Field label="Emergency contact" value={v.emergencyContact} />
            <Field label="Notes" value={v.notes} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Background check</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Badge className={cn("text-sm", CHECK_BADGE[v.check])}>{CHECK_LABELS[v.check]}</Badge>
            {v.checkStatus === "cleared" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cleared" value={dateLabel(v.checkClearedOn)} />
                <Field label="Expires" value={v.checkExpiresOn ? dateLabel(v.checkExpiresOn) : "No expiry"} />
              </div>
            )}
            {v.checkNote && <Field label="Note" value={v.checkNote} />}
            {v.checkUpdatedByName && <p className="text-xs text-muted-foreground">Updated by {v.checkUpdatedByName}</p>}
            {canManage && <Button size="sm" variant="secondary" onClick={() => setModal("check")} className="w-full cursor-pointer">Update check</Button>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2"><Clock className="size-4" />Hours</CardTitle>
          <span className="text-sm text-muted-foreground">Total <span className="font-semibold text-foreground tabular-nums">{hoursText(v.totalMinutes)}</span></span>
        </CardHeader>
        <CardContent>
          {hours.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">{v.status === "applied" ? "Hours can be logged once they're active." : "No hours logged yet."}</p>
          ) : (
            <ul className="divide-y -mx-2">
              {hours.map((h) => (
                <li key={h._id} className="flex items-center gap-3 px-2 py-2.5">
                  <span className="w-24 shrink-0 text-sm">{dateLabel(h.day)}</span>
                  <span className="w-16 shrink-0 text-sm font-medium tabular-nums">{hoursText(h.minutes)}</span>
                  <span className="flex-1 min-w-0 text-sm text-muted-foreground truncate">{h.activity ?? "—"}</span>
                  <span className="hidden sm:block text-xs text-muted-foreground shrink-0">by {h.loggedByName}</span>
                  {canManage && (
                    <Button variant="ghost" size="icon" className="size-7 text-muted-foreground cursor-pointer" aria-label="Remove hours"
                      onClick={() => onRemoveHours(h._id, `${hoursText(h.minutes)} on ${dateLabel(h.day)}`)}><Trash2 className="size-3.5" /></Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {hours.length === 100 && <p className="text-xs text-muted-foreground pt-2">Showing the 100 most recent visits.</p>}
        </CardContent>
      </Card>

      {modal === "edit" && <ProfileDialog mode="edit" volunteer={v} onClose={() => setModal(null)} />}
      {modal === "check" && <CheckDialog volunteer={v} onClose={() => setModal(null)} />}
      {modal === "hours" && <HoursDialog volunteerId={v._id} name={v.name} onClose={() => setModal(null)} />}
      {ConfirmDialog}
    </div>
  );
}

export default function VolunteerDetailPage() {
  const { id } = useParams();
  return (
    <>
      <AuthLoading><div className="p-6 max-w-4xl mx-auto"><Skeleton className="h-64 w-full" /></div></AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <p className="text-muted-foreground">Sign in to view this volunteer.</p>
          <SignInButton />
        </div>
      </Unauthenticated>
      <Authenticated>{id && <VolunteerInner key={id} id={id} />}</Authenticated>
    </>
  );
}
