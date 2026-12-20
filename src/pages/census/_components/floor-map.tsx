import { CalendarClock, ListOrdered } from "lucide-react";
import { ROOM_STATUS_LABELS } from "@/convex/availabilityLogic.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { cn } from "@/lib/utils.ts";
import { plural } from "@/lib/plural.ts";
import { STATUS_ORDER, STATUS_STYLES, type BoardRoom } from "../_lib/board.ts";

const NO_FLOOR = "No floor set";
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

type Floor = { name: string; wings: { name: string; rooms: BoardRoom[] }[]; open: number };

/** Floors top-down like a building elevation, wings side by side along each floor. */
function buildFloors(rooms: BoardRoom[]): Floor[] {
  const byFloor = new Map<string, BoardRoom[]>();
  for (const r of rooms) {
    const key = r.floor?.trim() || NO_FLOOR;
    byFloor.set(key, [...(byFloor.get(key) ?? []), r]);
  }
  return [...byFloor.entries()]
    // Highest floor on top; unassigned apartments sit at the bottom
    .sort(([a], [b]) => (a === NO_FLOOR ? 1 : b === NO_FLOOR ? -1 : natural.compare(b, a)))
    .map(([name, list]) => {
      const byWing = new Map<string, BoardRoom[]>();
      for (const r of list) byWing.set(r.wing ?? "", [...(byWing.get(r.wing ?? "") ?? []), r]);
      const wings = [...byWing.entries()]
        .sort(([a], [b]) => natural.compare(a, b))
        .map(([wing, rs]) => ({ name: wing, rooms: rs.sort((x, y) => natural.compare(x.roomNumber, y.roomNumber)) }));
      return { name, wings, open: list.filter((r) => r.status === "available").length };
    });
}

function floorTitle(name: string) {
  return name === NO_FLOOR || /floor/i.test(name) ? name : `Floor ${name}`;
}

function Tile({ room, onClick }: { room: BoardRoom; onClick?: () => void }) {
  const s = STATUS_STYLES[room.status];
  const who = room.status === "occupied" ? room.residentName : room.status === "reserved" ? room.holdName : null;
  const title = [`Apt ${room.roomNumber}`, ROOM_STATUS_LABELS[room.status], who].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "relative w-[84px] h-[64px] shrink-0 rounded-lg border p-1.5 text-left flex flex-col justify-between transition-shadow",
        s.card,
        onClick && "cursor-pointer hover:shadow-md hover:-translate-y-px",
        room.holdExpired && "ring-2 ring-destructive/60",
      )}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-semibold tabular-nums truncate">{room.roomNumber}</span>
        <span className={cn("size-2 rounded-full shrink-0", s.dot)} />
      </div>
      <span className="text-[10px] leading-tight text-muted-foreground line-clamp-2">{who ?? ROOM_STATUS_LABELS[room.status]}</span>
      <div className="absolute -top-1.5 -right-1.5 flex gap-0.5">
        {room.noticeDaysLeft !== null && <span className="size-4 rounded-full bg-violet-600 text-white grid place-items-center" title="Move-out notice"><CalendarClock className="size-2.5" /></span>}
        {room.status === "available" && room.matchCount > 0 && (
          <span className="h-4 min-w-4 px-1 rounded-full bg-emerald-700 text-white text-[9px] font-semibold grid place-items-center" title={`${room.matchCount} on the waitlist want this`}>{room.matchCount}</span>
        )}
      </div>
    </button>
  );
}

export default function FloorMap({ rooms, onSelect }: { rooms: BoardRoom[]; onSelect?: (id: Id<"rooms">) => void }) {
  const floors = buildFloors(rooms);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {STATUS_ORDER.map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-sm", STATUS_STYLES[s].dot)} />{ROOM_STATUS_LABELS[s]}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-violet-500" />Notice given</span>
        <span className="flex items-center gap-1.5"><ListOrdered className="size-3 text-emerald-700" />Waitlist matches</span>
      </div>

      <div className="rounded-2xl border bg-muted/30 p-2 sm:p-3 space-y-2">
        {floors.map((f) => (
          <section key={f.name} className="rounded-xl border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b">
              <h3 className="text-sm font-semibold">{floorTitle(f.name)}</h3>
              <span className="text-xs text-muted-foreground">{f.open} open · {plural(f.wings.reduce((n, w) => n + w.rooms.length, 0), "apartment")}</span>
            </header>
            <div className="flex flex-wrap gap-x-6 gap-y-3 p-3">
              {f.wings.map((w) => (
                <div key={w.name} className="space-y-1.5 min-w-0">
                  {w.name && <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">{w.name}</p>}
                  <div className="flex flex-wrap gap-2">
                    {w.rooms.map((r) => <Tile key={r._id} room={r} onClick={onSelect ? () => onSelect(r._id) : undefined} />)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {floors.some((f) => f.name === NO_FLOOR) && (
        <p className="text-xs text-muted-foreground">Tip: set each apartment's floor (open it, then Edit) to place it on the right floor.</p>
      )}
    </div>
  );
}
