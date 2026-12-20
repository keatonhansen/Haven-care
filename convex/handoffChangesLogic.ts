// Pure rules for the shift handoff's "Changed since last shift" list. Shared by the backend
// query, the handoff page and tests. A change counts when it happened inside the shift being
// handed over: from the shift's start (inclusive) to its end (exclusive).
import type { Id } from "./_generated/dataModel.d.ts";
import { CODE_STATUS_LABELS, type StoredDirective } from "./codeStatusLogic.ts";

export type ChangeKind =
  | "fall" | "incident" | "transfer" | "code_status" | "allergy" | "admission" | "discharge"
  | "med_change" | "med_refusal" | "order" | "room" | "note";

/** Same scale as the app's status tones; red is kept for serious incidents only. */
export type ChangeTone = "critical" | "warning" | "info";

export type ChangeItem = {
  key: string;
  /** null for facility-wide incidents */
  leadId: Id<"leads"> | null;
  residentName: string;
  unitNumber: string | null;
  kind: ChangeKind;
  text: string;
  /** ISO timestamp, or null when only the day is known */
  at: string | null;
  by: string | null;
  tone: ChangeTone;
  /** Resident profile section that shows the full record */
  tab: string;
};

export type ChangeGroup = {
  key: string;
  leadId: Id<"leads"> | null;
  residentName: string;
  unitNumber: string | null;
  tone: ChangeTone;
  items: ChangeItem[];
};

export type ChangeWindow = { startMs: number; endMs: number };

export const CHANGE_LABELS: Record<ChangeKind, string> = {
  fall: "Fall",
  incident: "Incident",
  transfer: "Hospital / transfer",
  code_status: "Code status",
  allergy: "Allergies",
  admission: "Admission",
  discharge: "Discharge",
  med_change: "Med change",
  med_refusal: "Refused / held med",
  order: "Order",
  room: "Room move",
  note: "New note",
};

/** The resident profile section (old `?tab=` names) where each kind of change lives. */
export const CHANGE_TAB: Record<ChangeKind, string> = {
  fall: "incidents",
  incident: "incidents",
  transfer: "overview",
  code_status: "medical",
  allergy: "medical",
  admission: "moves",
  discharge: "moves",
  med_change: "medications",
  med_refusal: "medications",
  order: "medications",
  room: "moves",
  note: "notes",
};

// Most important first: what could hurt someone if the incoming shift missed it
const KIND_ORDER: ChangeKind[] = [
  "fall", "incident", "transfer", "code_status", "allergy", "admission", "discharge",
  "med_change", "med_refusal", "order", "room", "note",
];
const KIND_RANK = new Map(KIND_ORDER.map((k, i) => [k, i]));
const TONE_RANK: Record<ChangeTone, number> = { critical: 0, warning: 1, info: 2 };
const INFO_KINDS = new Set<ChangeKind>(["admission", "discharge", "order", "room", "note"]);

export function toneFor(kind: ChangeKind, severity?: string): ChangeTone {
  if (kind === "fall" || kind === "incident") return severity === "high" || severity === "critical" ? "critical" : "warning";
  return INFO_KINDS.has(kind) ? "info" : "warning";
}

/** True when the moment falls inside the shift: start inclusive, end exclusive. */
export function inWindow(at: string | number | null | undefined, w: ChangeWindow): boolean {
  if (at === null || at === undefined || at === "") return false;
  const ms = typeof at === "number" ? at : Date.parse(at);
  return Number.isFinite(ms) && ms >= w.startMs && ms < w.endMs;
}

type AuditLike = { action: string; resourceType: string; description: string; before?: string; after?: string };
export type ClassifiedChange = { kind: ChangeKind; text: string; tab?: string };

function parseJson(json: string | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
// New medications are read from the eMAR directly (so pharmacy deliveries count too), so the
// "added" audit entry is skipped here to avoid listing the same med twice.
const MED_ACTIONS = new Set(["medication.update", "medication.discontinue", "medication.delete"]);

function codeLabel(v: unknown): string {
  const key = text(v) as StoredDirective;
  return CODE_STATUS_LABELS[key] ?? (text(v) || "not on file");
}

/** Edits to the resident record that the next shift has to know about. */
function profileEdits(before: Record<string, unknown>, after: Record<string, unknown>): ClassifiedChange[] {
  const changed = (k: string) => k in after && text(after[k]) !== text(before[k]);
  const out: ClassifiedChange[] = [];
  if (changed("advanceDirective")) out.push({ kind: "code_status", text: `Code status changed to ${codeLabel(after.advanceDirective)}` });
  if (changed("allergies")) {
    const now = text(after.allergies);
    out.push({ kind: "allergy", text: now ? `Allergies updated: ${now}` : "Allergies cleared" });
  }
  if (changed("unitNumber")) {
    const room = text(after.unitNumber);
    out.push({ kind: "room", text: room ? `Room changed to ${room}` : "Room cleared" });
  }
  return out;
}

/**
 * Turns one audit-log entry into the handoff changes it represents (usually zero or one).
 * Routine edits (a phone number, a confirmed code status) return nothing.
 */
export function classifyAuditLog(log: AuditLike): ClassifiedChange[] {
  const { action, resourceType, description } = log;
  if (resourceType === "medication") return MED_ACTIONS.has(action) ? [{ kind: "med_change", text: description }] : [];
  if (resourceType === "lab_order") return [{ kind: "order", text: description, tab: "medical" }];
  if (resourceType === "code_status") {
    const before = parseJson(log.before).status;
    const after = parseJson(log.after).status;
    return after !== undefined && after !== before ? [{ kind: "code_status", text: description }] : [];
  }
  if (resourceType === "resident_leave") {
    return action === "create" || /returned from/i.test(description) ? [{ kind: "transfer", text: description }] : [];
  }
  if (resourceType === "discharge_notice") return action === "discharge_notice.create" ? [{ kind: "discharge", text: description }] : [];
  if (resourceType === "room") return [{ kind: "room", text: description }];
  if (action === "lead.stage_change") {
    const stage = /"(\w+)"/.exec(description)?.[1];
    if (stage === "moved_in") return [{ kind: "admission", text: "Moved in" }];
    if (stage === "moved_out") return [{ kind: "discharge", text: "Moved out" }];
    return [];
  }
  if (action === "lead.update") return profileEdits(parseJson(log.before), parseJson(log.after));
  return [];
}

const byImportance = (a: ChangeItem, b: ChangeItem) =>
  TONE_RANK[a.tone] - TONE_RANK[b.tone] ||
  (KIND_RANK.get(a.kind) ?? 99) - (KIND_RANK.get(b.kind) ?? 99) ||
  (b.at ?? "").localeCompare(a.at ?? "");

/**
 * One group per resident, most urgent resident first. Identical entries (the same text logged
 * twice, e.g. as a note and an audit entry) are shown once.
 */
export function groupChanges(items: ChangeItem[]): ChangeGroup[] {
  const seen = new Set<string>();
  const groups = new Map<string, ChangeGroup>();
  for (const item of [...items].sort(byImportance)) {
    const groupKey = item.leadId ?? "facility";
    const dupe = `${groupKey}|${item.text.trim().toLowerCase()}`;
    if (seen.has(dupe)) continue;
    seen.add(dupe);
    const group = groups.get(groupKey);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(groupKey, {
        key: groupKey, leadId: item.leadId, residentName: item.residentName, unitNumber: item.unitNumber, tone: item.tone, items: [item],
      });
    }
  }
  return [...groups.values()].sort(
    (a, b) => byImportance(a.items[0], b.items[0]) || a.residentName.localeCompare(b.residentName),
  );
}
