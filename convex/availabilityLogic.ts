// Pure rules for the apartment board and waitlist.

export type RoomStatus = "available" | "occupied" | "reserved" | "maintenance";
export type WaitStatus = "active" | "offered" | "placed" | "removed";

/** Board labels. The stored values predate the board, so "reserved" means on hold, "maintenance" turnover. */
export const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  occupied: "Occupied",
  available: "Vacant",
  reserved: "On hold",
  maintenance: "Turnover",
};

export const ROOM_TYPE_LABELS: Record<string, string> = {
  private: "Private",
  semi_private: "Semi-private",
  studio: "Studio",
  one_bedroom: "1 Bedroom",
};

export const BOARD_ROLES = ["corporate", "admin", "sales", "front_desk", "marketing"] as const;

type Room = { roomType: string; wing?: string };
type Entry = { roomTypes: string[]; wings: string[] };

/** An empty preference list means any. */
export function matches(room: Room, entry: Entry): boolean {
  const typeOk = entry.roomTypes.length === 0 || entry.roomTypes.includes(room.roomType);
  const wingOk = entry.wings.length === 0 || (!!room.wing && entry.wings.includes(room.wing));
  return typeOk && wingOk;
}

/** Waitlist order: explicit rank, then oldest first. */
export function byPriority<T extends { rank: number; addedOn: string }>(a: T, b: T): number {
  return a.rank - b.rank || a.addedOn.localeCompare(b.addedOn);
}

/** The highest-priority open entries an apartment fits. */
export function matchingEntries<T extends Entry & { rank: number; addedOn: string; status: WaitStatus }>(room: Room, entries: T[]): T[] {
  return entries.filter((e) => e.status === "active" && matches(room, e)).sort(byPriority);
}

/** Whole days between two YYYY-MM-DD dates. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A hold that has passed its end date should be released. */
export const holdExpired = (holdUntil: string | undefined, today: string) => !!holdUntil && holdUntil < today;

/** Rank to move an entry up or down: swaps with its neighbor in priority order. */
export function swapTarget<T extends { _id: string; rank: number; addedOn: string }>(entries: T[], id: string, dir: "up" | "down"): [T, T] | null {
  const sorted = [...entries].sort(byPriority);
  const i = sorted.findIndex((e) => e._id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= sorted.length) return null;
  return [sorted[i], sorted[j]];
}

/** Days until a planned move-out; negative once the date has passed. Null when no notice. */
export const noticeDaysLeft = (plannedMoveOut: string | undefined, today: string) => (plannedMoveOut ? daysBetween(today, plannedMoveOut) : null);

/** Notice dates must be real days, and the move-out can't come before the notice. */
export function noticeError(noticeGivenOn: string, plannedMoveOut: string): string | null {
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  if (!ok(noticeGivenOn) || !ok(plannedMoveOut)) return "Use valid dates";
  if (plannedMoveOut < noticeGivenOn) return "The move-out date can't be before the notice date";
  return null;
}
