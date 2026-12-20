import { format } from "date-fns";
import type { HandoffReport } from "@/convex/handoff.ts";
import { CHANGE_LABELS } from "@/convex/handoffChangesLogic.ts";
import type { ReportSection } from "@/lib/survey-export.ts";

export type SectionKey = "incidents" | "vitals" | "clinicalWatch" | "prnDoses" | "refusedMeds" | "missedCare" | "workOrders" | "appointments";

const time = (iso: string | null) => (iso ? format(new Date(iso), "h:mm a") : "–");
const dayTime = (iso: string) => format(new Date(iso), "EEE h:mm a");
const who = (r: { residentName: string; unitNumber: string | null }) => (r.unitNumber ? `${r.residentName} (${r.unitNumber})` : r.residentName);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export type HandoffItem = { key: string; title: string; detail: string; meta: string; tone: "red" | "amber" | "neutral" };

export type HandoffSection = {
  key: SectionKey;
  title: string;
  emptyText: string;
  items: HandoffItem[];
  pdf: ReportSection;
};

/** One definition per section, used for both the on-screen cards and the PDF. */
export function buildSections(r: HandoffReport): HandoffSection[] {
  const sections: Omit<HandoffSection, "pdf">[] = [
    {
      key: "incidents", title: "New incidents", emptyText: "No incidents this shift",
      items: r.incidents.map((i) => ({
        key: i.id, title: `${who(i)} · ${cap(i.type)}`, detail: i.description,
        meta: `${cap(i.severity)} severity · ${i.when.length > 10 ? time(i.when) : "time not recorded"} · ${cap(i.status)}`,
        tone: i.severity === "high" || i.severity === "critical" ? "red" : "amber",
      })),
    },
    {
      key: "vitals", title: "Vitals out of range", emptyText: "All vitals taken this shift were in range",
      items: r.vitals.map((x) => ({
        key: x.id, title: who(x), detail: x.flags.join(", "),
        meta: `${time(x.recordedAt)}${x.recordedBy ? ` · ${x.recordedBy}` : ""}`, tone: "amber",
      })),
    },
    {
      key: "clinicalWatch", title: "Weight loss and reviews coming up", emptyText: "No weight loss flags or reviews coming up",
      items: r.clinicalWatch.map((c) => ({
        key: c.id, title: `${who(c)} · ${c.title}`, detail: c.detail,
        meta: c.kind === "weight" ? "Notify nurse and physician" : "Coming up",
        tone: c.kind === "weight" ? "red" : "amber",
      })),
    },
    {
      key: "prnDoses", title: "PRN doses given", emptyText: "No as-needed doses given",
      items: r.prnDoses.map((d) => ({
        key: d.id, title: `${who(d)} · ${d.medication}`,
        detail: d.reason ? `For: ${d.reason}` : "No reason recorded",
        meta: `${time(d.givenAt)}${d.givenBy ? ` · ${d.givenBy}` : ""} · ${d.effectiveness ? `Follow-up: ${cap(d.effectiveness)}` : "Effectiveness follow-up still due"}`,
        tone: d.effectiveness ? "neutral" : "amber",
      })),
    },
    {
      key: "refusedMeds", title: "Refused or held meds", emptyText: "No refused or held doses",
      items: r.refusedMeds.map((m) => ({
        key: m.id, title: `${who(m)} · ${m.medication}`,
        detail: `${cap(m.status)} at ${cap(m.timeWindow)} pass${m.note ? `: ${m.note}` : ""}`,
        meta: m.by ?? "", tone: m.status === "refused" ? "amber" : "neutral",
      })),
    },
    {
      key: "missedCare", title: "Missed or refused care", emptyText: "All personal care was charted",
      items: r.missedCare.map((c, i) => ({
        key: `${c.leadId}-${c.taskLabel}-${i}`, title: `${who(c)} · ${c.taskLabel}`,
        detail: c.outcome === "missed" ? "Not charted" : c.outcome === "refused" ? `Refused${c.reason ? `: ${c.reason}` : ""}` : `Ate ${c.mealPercent}%`,
        meta: c.staffName ?? "", tone: c.outcome === "missed" ? "red" : "amber",
      })),
    },
    {
      key: "workOrders", title: "Open work orders", emptyText: "No open work orders",
      items: r.workOrders.map((o) => ({
        key: o.id, title: `${cap(o.type)}${o.place ? ` · ${o.place}` : ""}`, detail: o.description,
        meta: `${cap(o.priority)} priority · ${cap(o.status)}${o.residentName ? ` · ${o.residentName}` : ""}`,
        tone: o.priority === "urgent" ? "red" : "neutral",
      })),
    },
    {
      key: "appointments", title: "Upcoming appointments", emptyText: "No resident appointments in the next 24 hours",
      items: r.appointments.map((a) => ({
        key: a.id, title: `${who(a)} · ${a.title}`, detail: a.location ?? "",
        meta: a.allDay ? `${format(new Date(a.startTime), "EEE MMM d")} · All day` : dayTime(a.startTime), tone: "neutral",
      })),
    },
  ];

  return sections.map((s) => ({
    ...s,
    pdf: {
      title: `${s.title} (${s.items.length})`,
      summary: [],
      head: ["Item", "Details", "When / who"],
      body: s.items.map((i) => [i.title, i.detail, i.meta]),
      emptyText: s.emptyText,
    },
  }));
}

/** Incidents and refused doses are already in "Changed since last shift", so the screen doesn't repeat them. */
export const SHOWN_IN_CHANGES = new Set<SectionKey>(["incidents", "refusedMeds"]);

/** The change list, overdue reviews and per-resident notes as PDF tables, in the order they appear on screen. */
export function buildTopPdfSections(r: HandoffReport): ReportSection[] {
  const changeRows = r.changes.flatMap((g) =>
    g.items.map((i) => [who(g), `${CHANGE_LABELS[i.kind]}: ${i.text}`, [i.at ? time(i.at) : null, i.by].filter(Boolean).join(" · ")]),
  );
  const notes = r.residents.flatMap((res) => res.notes.map((n) => [who(res), n.text, `${n.by} · ${time(n.at)}`]));
  return [
    { title: `Changed since last shift (${changeRows.length})`, summary: [], head: ["Resident", "Change", "When / who"], body: changeRows, emptyText: "No changes since last shift" },
    {
      title: `Overdue reassessments (${r.overdueReviews.length})`, summary: [], head: ["Resident", "Review", "Overdue"],
      body: r.overdueReviews.map((o) => [who(o), o.label, `${o.daysOverdue} day${o.daysOverdue === 1 ? "" : "s"}`]),
      emptyText: "No overdue reassessments",
    },
    { title: `Resident handoff notes (${notes.length})`, summary: [], head: ["Resident", "Note", "By"], body: notes, emptyText: "No resident notes" },
  ];
}
