// Pure helpers for Claude drafting (shift handoffs, incident write-ups, care notes).
// No Convex or OpenAI imports, so it can be unit tested and shared with the browser.
import type { HandoffReport } from "./handoff.ts";

export const MAX_ROUGH_CHARS = 4000;
export const MAX_DRAFT_INPUT = 8000;

export type DraftKind = "handoff" | "incident" | "care_note";

/** Shared rules so every draft stays factual and reviewable. */
const BASE_RULES = `Rules:
- Use only the facts given. Never invent names, times, vitals, doses or outcomes.
- If something important is missing, leave it out of the text; do not write placeholders like [time].
- Plain, professional language staff can read quickly. No markdown headings, no bold, no emojis.
- Staff will review and edit your draft before it is saved.`;

export const HANDOFF_PROMPT = `You write shift handoff notes for an assisted living community. The incoming shift reads them at the start of their shift.

Write a short handoff (under 250 words):
- Start with the 1-3 most important things to watch, most urgent first.
- Then a short line per resident who needs follow-up: name (unit), what happened, what to watch or do.
- End with facility items (work orders, appointments coming up) only if relevant.
- Use "- " bullets. Group by resident. Skip residents with nothing notable.
${BASE_RULES}`;

export const INCIDENT_PROMPT = `You help caregivers in an assisted living community write incident reports from their rough notes.

Return ONLY a JSON object with these keys:
{
  "description": "Objective, factual account of what happened: who, where, when, what was observed. Third person, past tense.",
  "immediateAction": "What staff did right after (assessment, first aid, who was called). Empty string if not mentioned.",
  "followUpNotes": "Follow-up plan or monitoring mentioned. Empty string if not mentioned.",
  "missing": ["Short questions about details a surveyor would expect but the notes don't include, e.g. 'What time did it happen?'"]
}
Write observations, not conclusions (say "found on the floor", not "fell" unless a fall was witnessed). No blame or opinions.
Keep "missing" to at most 5 items.
${BASE_RULES}`;

export const CARE_NOTE_PROMPT = `You tidy up care notes for an assisted living community.

Rewrite the staff member's note into a clear, professional care note:
- Keep every fact; add none. Keep it about the same length or shorter.
- Third person, objective, past or present tense as appropriate.
- Fix spelling and grammar; expand unclear shorthand only when the meaning is certain.
- Return only the rewritten note text.
${BASE_RULES}`;

export const CLINICAL_SUMMARY_PROMPT = `You are a clinical documentation specialist for an assisted living community.
Write a narrative clinical note summarizing the resident's recent health status, functional abilities, incidents and activities.
- Professional clinical style, third person
- Organize: current health status, functional status, recent incidents, care observations, items needing follow-up
- 200-400 words, plain paragraphs
${BASE_RULES}`;

export const CARE_PLAN_PROMPT = `You are a care planning specialist for an assisted living community. Based on the clinical data, give 3-5 concise, practical care plan recommendations as a numbered list. Information only: never change orders or diagnose.`;

export type CheckedText = { ok: true; value: string } | { ok: false; message: string };

/** Trims input and enforces a non-empty, bounded length. */
export function checkText(raw: string, max: number, emptyMessage: string): CheckedText {
  const value = raw.trim();
  if (!value) return { ok: false, message: emptyMessage };
  if (value.length > max) return { ok: false, message: `Keep it under ${max} characters` };
  return { ok: true, value };
}

const who = (r: { residentName: string; unitNumber: string | null }) =>
  r.unitNumber ? `${r.residentName} (unit ${r.unitNumber})` : r.residentName;

/** The handoff report as plain lines for Claude. Times stay ISO; the prompt says not to mention them as UTC. */
export function handoffFacts(report: HandoffReport): string {
  const section = (title: string, lines: string[]) => (lines.length ? `${title}:\n${lines.map((l) => `- ${l}`).join("\n")}` : "");
  return [
    section("Incidents", report.incidents.map((i) => `${who(i)}: ${i.type.replace(/_/g, " ")}, severity ${i.severity}, status ${i.status.replace(/_/g, " ")}. ${i.description.slice(0, 300)}`)),
    section("Vitals out of range", report.vitals.map((v) => `${who(v)}: ${v.flags.join(", ")}`)),
    section("Weight and reviews to watch", report.clinicalWatch.map((c) => `${who(c)}: ${c.title} - ${c.detail}`)),
    section("Overdue reassessments", report.overdueReviews.map((r) => `${who(r)}: ${r.label} overdue by ${r.daysOverdue} day${r.daysOverdue === 1 ? "" : "s"}`)),
    section("As-needed (PRN) doses given", report.prnDoses.map((p) => `${who(p)}: ${p.medication}${p.reason ? `, reason: ${p.reason}` : ""}${p.effectiveness ? `, effect: ${p.effectiveness}` : ""}`)),
    section("Medications refused or held", report.refusedMeds.map((m) => `${who(m)}: ${m.medication} ${m.status}${m.note ? ` (${m.note})` : ""}`)),
    section("Missed or refused care", report.missedCare.map((c) => `${c.unitNumber ? `${c.residentName} (unit ${c.unitNumber})` : c.residentName}: ${c.taskLabel} ${c.outcome.replace(/_/g, " ")}${c.reason ? ` (${c.reason})` : ""}`)),
    section("Open work orders", report.workOrders.slice(0, 15).map((w) => `${w.priority} ${w.type}: ${w.description.slice(0, 150)}${w.place ? ` at ${w.place}` : ""}`)),
    section("Appointments coming up", report.appointments.map((a) => `${who(a)}: ${a.title} at ${a.startTime}${a.location ? `, ${a.location}` : ""}`)),
  ].filter(Boolean).join("\n\n") || "Nothing was flagged during this shift.";
}

export type IncidentDraft = { description: string; immediateAction: string; followUpNotes: string; missing: string[] };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Reads Claude's JSON reply, tolerating code fences or extra text around it. Null when unusable. */
export function parseIncidentDraft(raw: string): IncidentDraft | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const o: unknown = JSON.parse(raw.slice(start, end + 1));
    if (!o || typeof o !== "object") return null;
    const r = o as Record<string, unknown>;
    const description = str(r.description);
    if (!description) return null;
    const missing = Array.isArray(r.missing) ? r.missing.map(str).filter(Boolean).slice(0, 5) : [];
    return { description, immediateAction: str(r.immediateAction), followUpNotes: str(r.followUpNotes), missing };
  } catch {
    return null;
  }
}

/** Removes markdown emphasis/headings Claude sometimes adds, so drafts drop cleanly into plain text fields. */
export function plainText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^\s*[*•]\s+/gm, "- ")
    .trim();
}
