import type { FunctionReturnType } from "convex/server";
import { format, parseISO } from "date-fns";
import { plural } from "@/lib/plural.ts";
import type { api } from "@/convex/_generated/api.js";
import type { ReportSection } from "@/lib/survey-export.ts";

export type CensusMonth = NonNullable<FunctionReturnType<typeof api.censusReport.monthly>>;

const fmtDay = (d: string | null) => (d ? format(parseISO(d), "MMM d, yyyy") : "");
const fmtPct = (n: number | null) => (n === null ? "—" : `${n}%`);
const fmtDays = (n: number | null) => (n === null ? "—" : plural(n, "day"));
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
const ROOM_TYPES: Record<string, string> = { private: "Private", semi_private: "Semi-private", studio: "Studio", one_bedroom: "1 bedroom" };
const WAIT_STATUS: Record<string, string> = { active: "Waiting", offered: "Offered", placed: "Placed", removed: "Removed" };

/** The headline numbers shown on screen and as the report's first table. */
export function summaryRows(r: CensusMonth): [string, string][] {
  const s = r.summary;
  return [
    ["Apartments", String(r.apartments)],
    ["Occupancy at start of month", `${fmtPct(s.openingPct)} (${plural(s.openingResidents, "resident")})`],
    [r.isPartial ? `Occupancy as of ${fmtDay(r.end)}` : "Occupancy at end of month", `${fmtPct(s.closingPct)} (${plural(s.closingResidents, "resident")})`],
    ["Vacant apartments", s.vacancies === null ? "—" : String(s.vacancies)],
    ["Move-ins", String(s.moveIns)],
    ["Move-outs", String(s.moveOuts)],
    ["Net change", signed(s.netChange)],
    ["On waitlist at end", String(s.waitlistEnd)],
    ["Added to waitlist", String(s.waitlistAdded)],
    ["Placed from waitlist", `${s.placements}${s.avgPlacementDays !== null ? ` (avg ${fmtDays(s.avgPlacementDays)} waiting)` : ""}`],
    ["Apartments turned over", String(s.turnovers)],
    ["Average turnover time", fmtDays(s.avgTurnoverDays)],
    ["Longest turnover", fmtDays(s.longestTurnoverDays)],
  ];
}

/** All report sections for one community. `prefix` labels sections when several communities share one PDF. */
export function censusSections(r: CensusMonth, prefix = false): ReportSection[] {
  const t = (title: string) => (prefix ? `${r.locationName}: ${title}` : title);
  const s = r.summary;
  const notes = [
    r.isPartial ? `Month in progress, numbers through ${fmtDay(r.end)}` : `${fmtDay(r.start)} to ${fmtDay(r.end)}`,
    ...(r.missingMoveIn > 0 ? [`${r.missingMoveIn} resident${r.missingMoveIn === 1 ? "" : "s"} with no move-in date not counted`] : []),
  ];
  return [
    { title: t("Census summary"), summary: notes, head: ["Measure", "Value"], body: summaryRows(r), emptyText: "", newPage: prefix },
    {
      title: t("Move-ins"), summary: [`${s.moveIns} this month`],
      head: ["Date", "Resident", "Apartment", "Care level"],
      body: r.moveIns.map((m) => [fmtDay(m.date), m.name, m.apartment ?? "", m.careLevel ?? ""]),
      emptyText: "No move-ins this month.",
    },
    {
      title: t("Move-outs"), summary: [`${s.moveOuts} this month`],
      head: ["Date", "Resident", "Apartment", "Length of stay"],
      body: r.moveOuts.map((m) => [fmtDay(m.date), m.name, m.apartment ?? "", m.stayDays === null ? "" : plural(m.stayDays, "day")]),
      emptyText: "No move-outs this month.",
    },
    {
      title: t("Waitlist"), summary: [`${s.waitlistEnd} waiting now`, `${s.placements} placed this month`],
      head: ["Name", "Status", "Added", "Placed", "Wants"],
      body: r.waitlist.map((w) => [
        w.name, WAIT_STATUS[w.status] ?? w.status, fmtDay(w.addedOn), w.status === "placed" ? fmtDay(w.closedOn) : "",
        w.roomTypes.length ? w.roomTypes.map((x) => ROOM_TYPES[x] ?? x).join(", ") : "Any",
      ]),
      emptyText: "Nobody on the waitlist.",
    },
    {
      title: t("Apartment turnover"), summary: [`${s.turnovers} finished`, `Average ${fmtDays(s.avgTurnoverDays)}`],
      head: ["Apartment", "Turnover started", "Ready", "Days"],
      body: r.turnovers.map((x) => {
        const days = Math.round((parseISO(x.endedOn).getTime() - parseISO(x.startedOn).getTime()) / 86_400_000);
        return [x.apartment, fmtDay(x.startedOn), fmtDay(x.endedOn), String(days)];
      }),
      emptyText: "No apartments finished turnover this month.",
    },
  ];
}

/** Side-by-side comparison for the all-communities PDF. */
export function comparisonSection(reports: CensusMonth[]): ReportSection {
  const totals = reports.reduce((a, r) => ({
    apartments: a.apartments + r.apartments, residents: a.residents + r.summary.closingResidents,
    ins: a.ins + r.summary.moveIns, outs: a.outs + r.summary.moveOuts, wait: a.wait + r.summary.waitlistEnd,
  }), { apartments: 0, residents: 0, ins: 0, outs: 0, wait: 0 });
  const pct = totals.apartments ? `${Math.round((totals.residents / totals.apartments) * 1000) / 10}%` : "—";
  return {
    title: "All communities",
    summary: [plural(reports.length, "community", "communities"), `${plural(totals.residents, "resident")} in ${plural(totals.apartments, "apartment")} (${pct})`, `${signed(totals.ins - totals.outs)} net`],
    head: ["Community", "Apartments", "Start", "End", "Move-ins", "Move-outs", "Net", "Waitlist", "Avg turnover", "Avg to placement"],
    body: [
      ...reports.map((r) => [
        r.locationName, String(r.apartments), fmtPct(r.summary.openingPct), fmtPct(r.summary.closingPct),
        String(r.summary.moveIns), String(r.summary.moveOuts), signed(r.summary.netChange), String(r.summary.waitlistEnd),
        fmtDays(r.summary.avgTurnoverDays), fmtDays(r.summary.avgPlacementDays),
      ]),
      ["Total", String(totals.apartments), "", pct, String(totals.ins), String(totals.outs), signed(totals.ins - totals.outs), String(totals.wait), "", ""],
    ],
    emptyText: "No communities.",
  };
}
