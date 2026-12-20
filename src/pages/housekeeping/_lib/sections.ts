import { isCleaningDue } from "@/convex/housekeepingLogic.ts";
import type { Absence, PlannerApartment, PlannerData } from "@/convex/housekeepingSections.ts";
import {
  DEFAULT_ZONES,
  dayWork,
  roomRanges,
  sectionLabel,
  suggestRooms,
  suggestZones,
  type DayWork,
} from "@/convex/housekeepingSectionsLogic.ts";
import { DAY_SHORT } from "./housekeeping.ts";

export type Section = { name: string; staffId?: PlannerData["staff"][number]["_id"] };
export type Draft = {
  sections: Section[];
  /** apartment number -> section index; apartments missing here are unassigned */
  rooms: Record<string, number>;
  zones: { name: string; section: number }[];
};

/** Distinct colors for up to six sections, readable in light and dark mode. */
export const SECTION_COLORS = [
  { bar: "bg-sky-500", soft: "bg-sky-500/10 border-sky-500/40", text: "text-sky-700 dark:text-sky-300" },
  { bar: "bg-amber-500", soft: "bg-amber-500/10 border-amber-500/40", text: "text-amber-700 dark:text-amber-300" },
  { bar: "bg-emerald-500", soft: "bg-emerald-500/10 border-emerald-500/40", text: "text-emerald-700 dark:text-emerald-300" },
  { bar: "bg-fuchsia-500", soft: "bg-fuchsia-500/10 border-fuchsia-500/40", text: "text-fuchsia-700 dark:text-fuchsia-300" },
  { bar: "bg-rose-500", soft: "bg-rose-500/10 border-rose-500/40", text: "text-rose-700 dark:text-rose-300" },
  { bar: "bg-teal-500", soft: "bg-teal-500/10 border-teal-500/40", text: "text-teal-700 dark:text-teal-300" },
] as const;

export const ABSENCE_REASONS = ["Sick", "Vacation", "Day off", "Other"] as const;

export const isMemoryCare = (apt: PlannerApartment) => apt.residents.some((r) => (r.careLevel ?? "").toLowerCase().includes("memory"));
export const hasLaundry = (apt: PlannerApartment) => apt.residents.some((r) => r.laundryService);

export function draftFromPlan(plan: NonNullable<PlannerData["plan"]>): Draft {
  return {
    sections: plan.sections,
    rooms: Object.fromEntries(plan.rooms.filter((r) => r.section < plan.sections.length).map((r) => [r.roomNumber, r.section])),
    zones: plan.zones.filter((z) => z.section < plan.sections.length),
  };
}

/** Balanced starting split for the community's real apartments. */
export function suggestedDraft(apartments: PlannerApartment[], count: number, keep?: Draft): Draft {
  const rooms = suggestRooms(apartments.map((a) => ({ roomNumber: a.roomNumber, weight: a.weight })), count);
  const zoneNames = keep?.zones.map((z) => z.name) ?? [...DEFAULT_ZONES];
  return {
    sections: Array.from({ length: count }, (_, i) => keep?.sections[i] ?? { name: "" }),
    rooms: Object.fromEntries(rooms.map((r) => [r.roomNumber, r.section])),
    zones: suggestZones(zoneNames, count),
  };
}

export const toPlanArgs = (d: Draft, apartments: PlannerApartment[]) => ({
  sections: d.sections,
  // Only apartments that still exist, so removed apartments drop out of the saved plan
  rooms: apartments.filter((a) => d.rooms[a.roomNumber] !== undefined).map((a) => ({ roomNumber: a.roomNumber, section: d.rooms[a.roomNumber] })),
  zones: d.zones,
});

export const labelOf = (d: Draft, i: number) => sectionLabel(i, d.sections[i]?.name);

/** Apartments needing a room cleaning (or laundry) on this weekday, per section. */
export function dueBySection(d: Draft, apartments: PlannerApartment[], weekday: number) {
  const out = d.sections.map(() => [] as PlannerApartment[]);
  for (const apt of apartments) {
    const s = d.rooms[apt.roomNumber];
    if (s === undefined) continue;
    const due = apt.residents.some(
      (r) => isCleaningDue({ frequency: r.frequency, cleaningDays: r.cleaningDays, laundryDay: r.laundryDay }, weekday) || (r.laundryService && r.laundryDay === weekday),
    );
    if (due) out[s].push(apt);
  }
  return out;
}

export const laundryToday = (apt: PlannerApartment, weekday: number) => apt.residents.some((r) => r.laundryService && r.laundryDay === weekday);

export function zonesBySection(d: Draft) {
  return d.sections.map((_, i) => d.zones.filter((z) => z.section === i).map((z) => z.name));
}

/** Day's work after coverage for anyone marked out. */
export function workFor(d: Draft, apartments: PlannerApartment[], date: string, absences: Absence[]): {
  work: DayWork<PlannerApartment>[];
  out: Map<number, string>;
} {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const out = new Map(absences.filter((a) => a.date === date && a.section < d.sections.length).map((a) => [a.section, a.reason]));
  return { work: dayWork(dueBySection(d, apartments, weekday), zonesBySection(d), new Set(out.keys())), out };
}

/** Plain-text day assignment, ready to paste into a text message. */
export function dayText(d: Draft, w: DayWork<PlannerApartment>, dateLabel: string, weekday: number): string {
  const lines = [
    dateLabel,
    `Common areas (do first): ${[...w.zones, ...w.coverZones.map((z) => z.zone)].join(", ") || "none"}`,
    `Apartments: ${roomRanges(w.rooms.map((a) => a.roomNumber))}`,
  ];
  if (w.coverRooms.length) {
    const from = [...new Set(w.coverRooms.map((c) => labelOf(d, c.from)))].join(", ");
    lines.push(`Covering for ${from}: ${roomRanges(w.coverRooms.map((c) => c.item.roomNumber))}`);
  }
  const laundry = [...w.rooms, ...w.coverRooms.map((c) => c.item)].filter((a) => laundryToday(a, weekday));
  if (laundry.length) lines.push(`Personal laundry pickup: ${roomRanges(laundry.map((a) => a.roomNumber))}`);
  return lines.join("\n");
}

export const MESSAGE_FOOTER = "Change beds and wash linens at every room cleaning. Mark each room Done in the app as you go, and report anything unusual to administration. Thank you!";

export const weekdayName = (weekday: number) => DAY_SHORT[weekday];
