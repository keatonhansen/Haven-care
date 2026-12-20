// Pure rules for splitting a community's apartments and common areas among housekeepers.
// Shared by the Convex functions, the planner UI and the tests.

import type { CleaningFrequency } from "./housekeepingLogic.ts";

export const MIN_SECTIONS = 2;
export const MAX_SECTIONS = 6;
export const MAX_ZONES = 40;
export const MAX_ZONE_NAME = 40;
export const MAX_SECTION_NAME = 60;
export const MAX_ROOMS = 1500;
export const SECTION_LETTERS = "ABCDEF";
/** A section within this many cleanings of an even split counts as balanced. */
export const BALANCE_TOLERANCE = 2;

export const DEFAULT_ZONES = [
  "Lobby", "Great Room", "Salon", "Public Bathrooms", "Laundry Rooms",
  "Hallways", "Discovery Room", "Fitness Center", "Theater", "Game Room",
] as const;

export type ZoneAssignment = { name: string; section: number };
export type RoomAssignment = { roomNumber: string; section: number };

/** Apartment numbers sort like a walking route: 101, 102, 110, 201A. */
export const compareRooms = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Cleanings a resident's plan needs each week. Vacant apartments need none. */
export function cleaningsPerWeek(frequency: CleaningFrequency, days: number[]): number {
  return frequency === "daily" ? 7 : new Set(days).size;
}

/**
 * Split apartments into contiguous runs (in room order) with about equal weekly cleanings,
 * so each housekeeper works one stretch of hallway.
 */
export function suggestRooms(rooms: { roomNumber: string; weight: number }[], sections: number): RoomAssignment[] {
  const sorted = [...rooms].sort((a, b) => compareRooms(a.roomNumber, b.roomNumber));
  const total = sorted.reduce((sum, r) => sum + r.weight, 0);
  const target = total / sections;
  let section = 0;
  let running = 0;
  return sorted.map((r) => {
    // Move on once this section is full, judged at the room's midpoint so the split stays even
    if (section < sections - 1 && target > 0 && running + r.weight / 2 > target * (section + 1)) section += 1;
    running += r.weight;
    return { roomNumber: r.roomNumber, section };
  });
}

export function suggestZones(names: readonly string[], sections: number): ZoneAssignment[] {
  return names.map((name, i) => ({ name, section: i % sections }));
}

/** Every zone moves to the next housekeeper, for teams that rotate common areas. */
export function rotateZones(zones: ZoneAssignment[], sections: number): ZoneAssignment[] {
  return zones.map((z) => ({ ...z, section: (z.section + 1) % sections }));
}

/** Weekly cleanings per section, and each section's distance from an even split. */
export function sectionLoads(
  rooms: RoomAssignment[],
  weightOf: (roomNumber: string) => number,
  sections: number,
): { loads: number[]; diffs: number[]; ideal: number } {
  const loads = Array.from({ length: sections }, () => 0);
  for (const r of rooms) if (r.section >= 0 && r.section < sections) loads[r.section] += weightOf(r.roomNumber);
  const ideal = loads.reduce((a, b) => a + b, 0) / sections;
  return { loads, diffs: loads.map((l) => Math.round(l - ideal)), ideal };
}

export type DayWork<T> = {
  rooms: T[];
  zones: string[];
  coverRooms: { item: T; from: number }[];
  coverZones: { zone: string; from: number }[];
};

/**
 * One day's work per section. When housekeepers are out, their rooms and zones go to whoever
 * has the lightest load that day. If everyone is out, nothing can be covered.
 */
export function dayWork<T>(rooms: T[][], zones: string[][], out: ReadonlySet<number>): DayWork<T>[] {
  const work: DayWork<T>[] = rooms.map((r, i) => ({
    rooms: out.has(i) ? [] : [...r],
    zones: out.has(i) ? [] : [...(zones[i] ?? [])],
    coverRooms: [],
    coverZones: [],
  }));
  const present = work.map((_, i) => i).filter((i) => !out.has(i));
  if (present.length === 0 || present.length === work.length) return work;

  const roomLoad = (i: number) => work[i].rooms.length + work[i].coverRooms.length;
  const zoneLoad = (i: number) => work[i].zones.length + work[i].coverZones.length;
  const lightest = (load: (i: number) => number) => present.reduce((best, i) => (load(i) < load(best) ? i : best));

  for (const from of [...out].sort((a, b) => a - b)) {
    if (from >= work.length) continue;
    for (const item of rooms[from]) work[lightest(roomLoad)].coverRooms.push({ item, from });
    for (const zone of zones[from] ?? []) work[lightest(zoneLoad)].coverZones.push({ zone, from });
  }
  return work;
}

/** "101–104, 110, 201A": compact list of apartments for schedules and texts. */
export function roomRanges(numbers: string[]): string {
  const sorted = [...new Set(numbers)].sort(compareRooms);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && /^\d+$/.test(sorted[j]) && /^\d+$/.test(sorted[j + 1]) && Number(sorted[j + 1]) === Number(sorted[j]) + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : sorted[i]);
    i = j + 1;
  }
  return parts.join(", ") || "none";
}

export type PlanInput = {
  sections: { name: string }[];
  rooms: RoomAssignment[];
  zones: ZoneAssignment[];
};

/** Returns a message for the first problem, or null when the plan can be saved. */
export function validatePlan(plan: PlanInput): string | null {
  const n = plan.sections.length;
  if (n < MIN_SECTIONS || n > MAX_SECTIONS) return `Plans need ${MIN_SECTIONS} to ${MAX_SECTIONS} housekeepers`;
  if (plan.sections.some((s) => s.name.trim().length > MAX_SECTION_NAME)) return "Housekeeper names must be 60 characters or fewer";
  const inRange = (s: number) => Number.isInteger(s) && s >= 0 && s < n;

  if (plan.rooms.length > MAX_ROOMS) return "Too many apartments in one plan";
  const seenRooms = new Set<string>();
  for (const r of plan.rooms) {
    const key = r.roomNumber.trim();
    if (!key) return "Apartment numbers can't be blank";
    if (seenRooms.has(key)) return `Apartment ${key} is listed twice`;
    if (!inRange(r.section)) return `Apartment ${key} is in a section that doesn't exist`;
    seenRooms.add(key);
  }

  if (plan.zones.length > MAX_ZONES) return `Plans can have up to ${MAX_ZONES} zones`;
  const seenZones = new Set<string>();
  for (const z of plan.zones) {
    const name = z.name.trim();
    if (!name) return "Zone names can't be blank";
    if (name.length > MAX_ZONE_NAME) return "Zone names must be 40 characters or fewer";
    const key = name.toLowerCase();
    if (seenZones.has(key)) return `There's already a zone called ${name}`;
    if (!inRange(z.section)) return `${name} is in a section that doesn't exist`;
    seenZones.add(key);
  }
  return null;
}

/** "Section A", or the housekeeper's name when one is set. */
export function sectionLabel(index: number, name?: string): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : `Section ${SECTION_LETTERS[index] ?? index + 1}`;
}
