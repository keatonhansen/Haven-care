import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { AlertTriangle, CalendarCheck, ChevronRight, Plus, Search, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { KIND_LABELS, needsAttention } from "@/convex/trainingLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { cn } from "@/lib/utils.ts";
import { todayLocal } from "@/pages/time-clock/_lib/format.ts";
import SessionDetailDialog from "./session-detail-dialog.tsx";
import SessionDialog from "./session-dialog.tsx";
import StaffRecordSheet from "./staff-record-sheet.tsx";
import StatusBadge from "./status-badge.tsx";
import { dateLabel, roleLabel, yearAgo } from "../_lib/status.ts";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";

type Recording = { attendees?: Id<"users">[] } | null;

export default function ManagerBoard({ selfName, isCorporate, defaultLocation }: {
  selfName: string; isCorporate: boolean; defaultLocation?: Id<"locations">;
}) {
  const locations = useQuery(api.locations.list);
  const { homeId: picked, choose: setPicked } = useHomeCommunity();
  const locationId = isCorporate ? picked ?? defaultLocation ?? locations?.[0]?._id : undefined;
  const skip = isCorporate && !locationId;
  const board = useQuery(api.training.board, skip ? "skip" : { locationId, today: todayLocal() });
  const sessions = useQuery(api.training.sessions, skip ? "skip" : { locationId, from: yearAgo() });

  const [search, setSearch] = useState("");
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [openStaff, setOpenStaff] = useState<Id<"users"> | null>(null);
  const [openSession, setOpenSession] = useState<Id<"training_sessions"> | null>(null);
  const [recording, setRecording] = useState<Recording>(null);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (board?.rows ?? []).filter((r) => (!attentionOnly || needsAttention(r.status)) && (!q || r.name.toLowerCase().includes(q)));
  }, [board, search, attentionOnly]);

  const all = board?.rows ?? [];
  const stats = [
    { label: "Staff", value: all.length, icon: Users, tone: "text-primary" },
    { label: "Fully current", value: all.filter((r) => r.status === "complete" || r.status === "not_applicable").length, icon: CalendarCheck, tone: "text-emerald-700 dark:text-emerald-400" },
    { label: "Need attention", value: all.filter((r) => needsAttention(r.status)).length, icon: AlertTriangle, tone: "text-red-700 dark:text-red-400" },
    { label: "Unsigned lines", value: all.reduce((s, r) => s + r.unsigned, 0), icon: CalendarCheck, tone: "text-amber-700 dark:text-amber-400" },
  ];

  if (board === null) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {isCorporate && locations && locationId && (
          <Select value={locationId} onValueChange={(v) => setPicked(v as Id<"locations">)}>
            <SelectTrigger className="h-10 w-full sm:w-48 cursor-pointer" aria-label="Community"><SelectValue /></SelectTrigger>
            <SelectContent>{locations.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <div className="flex-1" />
        <Button onClick={() => setRecording({})} disabled={!board?.locationId} className="cursor-pointer"><Plus className="w-4 h-4" />Record training</Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground"><s.icon className={cn("w-4 h-4", s.tone)} />{s.label}</div>
            {board === undefined ? <Skeleton className="h-7 w-12 mt-1" /> : <p className="text-2xl font-semibold tabular-nums pt-1">{s.value}</p>}
          </div>
        ))}
      </div>

      <Tabs defaultValue="staff">
        <TabsList>
          <TabsTrigger value="staff" className="cursor-pointer">Staff</TabsTrigger>
          <TabsTrigger value="sessions" className="cursor-pointer">Sessions</TabsTrigger>
        </TabsList>

        <TabsContent value="staff" className="pt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-48">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff..." className="pl-9 h-10" />
            </div>
            <Button variant={attentionOnly ? "default" : "secondary"} onClick={() => setAttentionOnly((v) => !v)} className="h-10 cursor-pointer">
              <AlertTriangle className="w-4 h-4" />Needs attention
            </Button>
          </div>
          {board === undefined ? (
            <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : !board.locationId ? (
            <Empty className="border rounded-xl"><EmptyHeader><EmptyMedia variant="icon"><Users /></EmptyMedia><EmptyTitle>No community assigned</EmptyTitle><EmptyDescription>Training is tracked per community.</EmptyDescription></EmptyHeader></Empty>
          ) : rows.length === 0 ? (
            <Empty className="border rounded-xl">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Users /></EmptyMedia>
                <EmptyTitle>{all.length === 0 ? "No staff at this community" : "Nobody matches"}</EmptyTitle>
                <EmptyDescription>{all.length === 0 ? "Add staff in the Staff Directory to track their training." : "Try a different search or filter."}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="rounded-xl border bg-card divide-y">
              {rows.map((r) => {
                const flagged = r.evaluation.requirements.filter((q) => needsAttention(q.status));
                return (
                  <button key={r.userId} type="button" onClick={() => setOpenStaff(r.userId)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 cursor-pointer">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{r.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {r.title ?? roleLabel(r.role)} · hired {dateLabel(r.hireDate)}
                        {flagged.length > 0 && <span className="text-red-700 dark:text-red-400"> · {flagged.map((q) => q.label).join(", ")}</span>}
                      </p>
                    </div>
                    {r.unsigned > 0 && <span className="hidden sm:inline text-xs text-amber-700 dark:text-amber-400">{r.unsigned} unsigned</span>}
                    <StatusBadge status={r.status} />
                    <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="sessions" className="pt-3">
          {sessions === undefined ? (
            <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
          ) : !sessions || sessions.length === 0 ? (
            <Empty className="border rounded-xl">
              <EmptyHeader>
                <EmptyMedia variant="icon"><CalendarCheck /></EmptyMedia>
                <EmptyTitle>No training sessions in the last year</EmptyTitle>
                <EmptyDescription>Record an in-service, orientation or competency session to start the record.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="rounded-xl border bg-card divide-y">
              {sessions.map((s) => (
                <button key={s._id} type="button" onClick={() => setOpenSession(s._id)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 cursor-pointer">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{s.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{dateLabel(s.date)} · {KIND_LABELS[s.kind]}{s.hours ? ` · ${s.hours} hr` : ""} · {s.trainerName}</p>
                  </div>
                  <div className="text-right text-xs shrink-0">
                    <p className="tabular-nums">{s.attendees} attended</p>
                    <p className={cn("tabular-nums", s.employeeSigned < s.attendees || s.supervisorSigned < s.attendees ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                      {s.employeeSigned}/{s.attendees} signed
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {openStaff && (
        <StaffRecordSheet userId={openStaff} onClose={() => setOpenStaff(null)} onRecord={(id) => { setOpenStaff(null); setRecording({ attendees: [id] }); }} />
      )}
      {openSession && <SessionDetailDialog sessionId={openSession} onClose={() => setOpenSession(null)} />}
      {recording && board?.locationId && (
        <SessionDialog locationId={board.locationId} staff={all} defaultTrainer={selfName} initialAttendees={recording.attendees} onClose={() => setRecording(null)} />
      )}
    </div>
  );
}
