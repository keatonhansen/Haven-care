// Turning a scanned training sign-in sheet or certificate into a training record.
import { v, type Infer } from "convex/values";
import { normalizeDate } from "./chartImportLogic.ts";
import {
  CORE_COMPETENCIES, INSERVICE_TOPICS, KIND_LABELS, ORIENTATION_ITEMS, TRAINING_KINDS, type TrainingKind,
} from "./trainingLogic.ts";

/** The filing target the reader picks for sign-in sheets and training certificates. */
export const TRAINING_TARGET = "training:sheet";
export const MAX_SHEET_NAMES = 200;

export const trainingKindValidator = v.union(
  v.literal("orientation"), v.literal("one_on_one"), v.literal("inservice"), v.literal("competency"), v.literal("admin_ce"),
);

/** What the reader found on the sheet, with each written name matched to staff where possible. */
export const trainingReadValidator = v.object({
  kind: v.optional(trainingKindValidator),
  title: v.optional(v.string()),
  date: v.optional(v.string()),
  hours: v.optional(v.number()),
  trainerName: v.optional(v.string()),
  topics: v.array(v.string()),
  competencies: v.array(v.string()),
  orientationItems: v.array(v.string()),
  attendees: v.array(v.object({ written: v.string(), userId: v.optional(v.id("users")) })),
});
export type TrainingRead = Infer<typeof trainingReadValidator>;

/** Subjects each kind of training records; other kinds record none. */
export const ITEMS_FOR: Partial<Record<TrainingKind, readonly { key: string; label: string }[]>> = {
  orientation: ORIENTATION_ITEMS,
  inservice: INSERVICE_TOPICS,
  competency: CORE_COMPETENCIES,
};

const EMPTY = new Set(["", "null", "none", "n/a", "na", "unknown", "-"]);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.replace(/\s+/g, " ").trim();
  return EMPTY.has(t.toLowerCase()) ? undefined : t.slice(0, max);
}

const keysFrom = (value: unknown, list: readonly { key: string }[]) =>
  Array.isArray(value) ? [...new Set(value.filter((k): k is string => typeof k === "string" && list.some((x) => x.key === k)))] : [];

/** Cleans the reader's raw "training" answer. Names are matched to staff afterwards. */
export function normalizeTraining(raw: unknown): Omit<TrainingRead, "attendees"> & { names: string[] } {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const kind = TRAINING_KINDS.find((k) => k === src.kind);
  const hours = typeof src.hours === "number" ? src.hours : typeof src.hours === "string" ? Number.parseFloat(src.hours) : NaN;
  const names = Array.isArray(src.attendees)
    ? src.attendees.map((n) => text(n, 120)).filter((n): n is string => !!n)
    : [];
  // The same name signed twice is one person; the first spelling is kept
  const seen = new Set<string>();
  const unique = names.filter((n) => !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase()));
  return {
    kind,
    title: text(src.title, 200),
    date: normalizeDate(src.date),
    hours: hours > 0 && hours <= 40 ? Math.round(hours * 100) / 100 : undefined,
    trainerName: text(src.trainerName, 120),
    topics: kind === "inservice" ? keysFrom(src.topics, INSERVICE_TOPICS) : [],
    competencies: kind === "competency" ? keysFrom(src.competencies, CORE_COMPETENCIES) : [],
    orientationItems: kind === "orientation" ? keysFrom(src.orientationItems, ORIENTATION_ITEMS) : [],
    names: unique.slice(0, MAX_SHEET_NAMES),
  };
}

export type TrainingCheck = {
  kind: TrainingKind;
  title: string;
  date: string;
  hours?: number;
  trainerName: string;
  itemCount: number;
  attendeeCount: number;
};

/** The first thing stopping a training record from being saved, or null. */
export function trainingProblem(t: TrainingCheck): string | null {
  if (!t.title.trim()) return "Describe the training activity";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !normalizeDate(t.date)) return "Enter the training date";
  if (!t.trainerName.trim()) return "Add who led the training";
  if (t.hours !== undefined && (!(t.hours > 0) || t.hours > 40)) return "Hours must be between 0 and 40";
  if ((t.kind === "one_on_one" || t.kind === "admin_ce") && !t.hours) return `${KIND_LABELS[t.kind]} needs the number of hours`;
  if (ITEMS_FOR[t.kind] && t.itemCount === 0) return `Pick what this ${KIND_LABELS[t.kind].toLowerCase()} covered`;
  if (t.attendeeCount === 0) return "Match at least one name to a staff member";
  return null;
}

/** Key lists for the reader's instructions. */
export const TRAINING_KEY_GUIDE = [
  `kind: one of ${TRAINING_KINDS.map((k) => `${k} (${KIND_LABELS[k]})`).join(", ")}`,
  `topics (in-service only): ${INSERVICE_TOPICS.map((t) => `${t.key} = ${t.label}`).join("; ")}`,
  `competencies (core competency only): ${CORE_COMPETENCIES.map((t) => `${t.key} = ${t.label}`).join("; ")}`,
  `orientationItems (orientation only): ${ORIENTATION_ITEMS.map((t) => `${t.key} = ${t.label}`).join("; ")}`,
].join("\n");
