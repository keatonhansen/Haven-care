import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, BedDouble, CalendarClock, Clock, DoorOpen, ListChecks, ListOrdered, Plus, Users } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { ROOM_STATUS_LABELS, ROOM_TYPE_LABELS, type RoomStatus } from "@/convex/availabilityLogic.ts";
import { LEVEL_STYLE } from "@/lib/day.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { dateLabel } from "@/pages/training/_lib/status.ts";
import { NOTICE_BADGE, STATUS_ORDER, STATUS_STYLES, daysText, noticeText, type BoardData, type BoardRoom } from "../_lib/board.ts";
import RoomDialog from "./room-dialog.tsx";
import StatusDialog from "./status-dialog.tsx";
import AwayBadge from "@/components/away-badge.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import FloorMap from "./floor-map.tsx";

type View = "grid" | "map";
const VIEW_KEY = "census-board-view";
const savedView = (): View => (localStorage.getItem(VIEW_KEY) === "map" ? "map" : "grid");

function RoomCard({ room, onClick }: { room: BoardRoom; onClick?: () => void }) {
  const s = STATUS_STYLES[room.status];
  const since = daysText(room.daysInStatus);
  const person = room.status === "occupied" ? room.residentName : room.status === "reserved" ? room.holdName : null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn("text-left rounded-xl border p-3 flex flex-col gap-1.5 transition-shadow min-w-0", s.card, onClick && "cursor-pointer hover:shadow-md")}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold tabular-nums">Apt {room.roomNumber}</span>
        <Badge className={cn("text-[11px] px-1.5", s.badge)}>{ROOM_STATUS_LABELS[room.status]}</Badge>
      </div>
      <p className="text-xs text-muted-foreground truncate">{[ROOM_TYPE_LABELS[room.roomType], room.wing].filter(Boolean).join(" · ")}</p>
      {person && <p className="text-sm font-medium truncate">{person}</p>}
      {room.away && <AwayBadge away={room.away} className="max-w-full" />}
      {room.status === "reserved" && room.holdUntil && (
        <p className={cn("text-xs flex items-center gap-1", room.holdExpired ? "text-destructive font-medium" : "text-muted-foreground")}>
          {room.holdExpired && <AlertTriangle className="size-3" />}
          {room.holdExpired ? "Hold expired" : "Held until"} {dateLabel(room.holdUntil)}
        </p>
      )}
      {room.noticeDaysLeft !== null && (
        <p className={cn("text-xs flex items-center gap-1 rounded-md px-1.5 py-0.5 w-fit font-medium", NOTICE_BADGE)}>
          <CalendarClock className="size-3" />Notice · {noticeText(room.noticeDaysLeft)}
        </p>
      )}
      {room.status === "maintenance" && (
        <p className="text-xs text-muted-foreground">{room.readyOn ? `Ready ${dateLabel(room.readyOn)}` : "No ready date"}</p>
      )}
      {room.makeReady && (
        <p className={cn("text-xs flex items-center gap-1 rounded-md px-1.5 py-0.5 w-fit font-medium",
          room.makeReady.ready ? LEVEL_STYLE.ok : "bg-background/70 text-muted-foreground")}>
          <ListChecks className="size-3" />
          {room.makeReady.ready ? "Ready for move-in" : `Make-ready ${room.makeReady.done}/${room.makeReady.total}`}
        </p>
      )}
      <div className="flex items-center gap-2 text-xs text-muted-foreground pt-0.5">
        {since && room.status !== "occupied" && <span className="flex items-center gap-1"><Clock className="size-3" />{since}</span>}
        {room.matchCount > 0 && (
          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium"><ListOrdered className="size-3" />{room.matchCount} waiting</span>
        )}
      </div>
    </button>
  );
}

export default function ApartmentBoard({ data, onOpenWaitlist }: { data: BoardData; onOpenWaitlist: () => void }) {
  const [wing, setWing] = useState("all");
  const [status, setStatus] = useState<RoomStatus | "all" | "notice">("all");
  const [selected, setSelected] = useState<Id<"rooms"> | null>(null);
  const [editing, setEditing] = useState<{ room: BoardRoom | null } | null>(null);
  const [view, setViewState] = useState<View>(savedView);
  const setView = (v: string) => {
    if (v !== "grid" && v !== "map") return;
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  };

  const total = data.rooms.length;
  const occupancy = total ? Math.round((data.counts.occupied / total) * 100) : 0;
  const shown = data.rooms
    .filter((r) => (wing === "all" || r.wing === wing) && (status === "all" || (status === "notice" ? r.noticeDaysLeft !== null : r.status === status)))
    // Soonest move-outs first when looking at notices
    .sort((a, b) => (status === "notice" ? (a.noticeDaysLeft ?? 0) - (b.noticeDaysLeft ?? 0) : 0));
  const selectedRoom = data.rooms.find((r) => r._id === selected) ?? null;
  const expired = data.rooms.filter((r) => r.holdExpired);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border bg-card p-3 col-span-2 sm:col-span-3 lg:col-span-1 text-left">
          <p className="text-xs text-muted-foreground">Occupancy</p>
          <p className="text-2xl font-semibold tabular-nums">{occupancy}%</p>
          <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${occupancy}%` }} /></div>
          <p className="text-xs text-muted-foreground mt-1.5">{data.counts.occupied} of {plural(total, "apartment")}</p>
        </div>
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(status === s ? "all" : s)}
            className={cn("rounded-xl border bg-card p-3 text-left cursor-pointer transition-shadow hover:shadow-md", status === s && "ring-2 ring-ring/40")}
          >
            <p className="text-xs text-muted-foreground flex items-center gap-1.5"><span className={cn("size-2 rounded-full", STATUS_STYLES[s].dot)} />{ROOM_STATUS_LABELS[s]}</p>
            <p className="text-2xl font-semibold tabular-nums">{data.counts[s]}</p>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setStatus(status === "notice" ? "all" : "notice")}
          className={cn("rounded-xl border bg-card p-3 text-left cursor-pointer transition-shadow hover:shadow-md", status === "notice" && "ring-2 ring-ring/40")}
        >
          <p className="text-xs text-muted-foreground flex items-center gap-1.5"><span className="size-2 rounded-full bg-violet-500" />Notice given</p>
          <p className="text-2xl font-semibold tabular-nums">{data.onNotice}</p>
        </button>
      </div>

      {expired.length > 0 && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm flex items-start gap-2">
          <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
          <span>{expired.length === 1 ? `The hold on Apt ${expired[0].roomNumber} has expired.` : `${expired.length} holds have expired (${expired.map((r) => r.roomNumber).join(", ")}).`} Release or extend so the apartment can be offered again.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {data.wings.length > 0 && (
          <Select value={wing} onValueChange={setWing}>
            <SelectTrigger className="w-44 cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All wings</SelectItem>
              {data.wings.map((w) => <SelectItem key={w} value={w}>{w}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <ToggleGroup type="single" value={view} onValueChange={setView} variant="outline" size="sm" aria-label="Board view">
          <ToggleGroupItem value="grid" className="cursor-pointer px-3">Grid</ToggleGroupItem>
          <ToggleGroupItem value="map" className="cursor-pointer px-3">Floor map</ToggleGroupItem>
        </ToggleGroup>
        {status !== "all" && <Button variant="ghost" size="sm" onClick={() => setStatus("all")}>Show all statuses</Button>}
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={onOpenWaitlist}><Users className="size-4" />{data.waitlistCount} on waitlist</Button>
        {data.awayCount > 0 && (
          <Button variant="ghost" size="sm" className="gap-1.5 text-amber-800" asChild>
            <Link to="/hospital-stays"><DoorOpen className="size-4" />{data.awayCount} resident{data.awayCount === 1 ? "" : "s"} out</Link>
          </Button>
        )}
        {data.canEdit && <Button size="sm" className="ml-auto" onClick={() => setEditing({ room: null })}><Plus className="size-4" />Add apartment</Button>}
      </div>

      {total === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><BedDouble /></EmptyMedia>
            <EmptyTitle>No apartments yet</EmptyTitle>
            <EmptyDescription>Add this community's apartments to track vacancies and holds.</EmptyDescription>
          </EmptyHeader>
          {data.canEdit && <EmptyContent><Button size="sm" onClick={() => setEditing({ room: null })}><Plus className="size-4" />Add apartment</Button></EmptyContent>}
        </Empty>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">No apartments match these filters.</p>
      ) : view === "map" ? (
        <FloorMap rooms={shown} onSelect={data.canEdit ? setSelected : undefined} />
      ) : (
        <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {shown.map((r) => <RoomCard key={r._id} room={r} onClick={data.canEdit ? () => setSelected(r._id) : undefined} />)}
        </div>
      )}

      {selectedRoom && (
        <StatusDialog
          key={selectedRoom._id}
          room={selectedRoom}
          canDelete={data.canDelete}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setSelected(null);
            setEditing({ room: selectedRoom });
          }}
        />
      )}
      {editing && <RoomDialog open room={editing.room} locationId={data.locationId} onClose={() => setEditing(null)} />}
    </div>
  );
}
