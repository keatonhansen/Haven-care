import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { FILING_TARGETS, targetByKey, type FilingTarget, type PersonKind } from "@/convex/scanInboxLogic.ts";
import { TRAINING_TARGET } from "@/convex/trainingScanLogic.ts";
import { VACCINE_TARGET } from "@/convex/residentVaccineLogic.ts";

export type InboxData = NonNullable<FunctionReturnType<typeof api.scanInbox.list>>;
export type InboxRow = InboxData["rows"][number];
export type Person = { _id: string; name: string };

/** What staff are about to file; starts from the reader's suggestion. */
export type Draft = {
  personKind: PersonKind | null;
  personId: string | null;
  target: string | null;
  issuedDate: string;
  expiryDate: string;
  certNumber: string;
  issuingBody: string;
};

export function draftFrom(row: InboxRow): Draft {
  const s = row.suggestion;
  return {
    personKind: s?.personKind ?? null,
    personId: (s?.personKind === "staff" ? row.matchedUserId : row.matchedLeadId) ?? null,
    target: s?.target ?? null,
    issuedDate: s?.issuedDate ?? "",
    expiryDate: s?.expiryDate ?? "",
    certNumber: s?.certNumber ?? "",
    issuingBody: s?.issuingBody ?? "",
  };
}

/** Training sheets and vaccine cards hold many entries, so they are confirmed in their own step. */
const hasOwnReview = (target: string | null) => target === TRAINING_TARGET || target === VACCINE_TARGET;

/** True when a draft names a person and a place, so it can be filed without opening it. */
export const isComplete = (d: Draft) => !!d.personKind && !!d.personId && !!targetByKey(d.target ?? undefined) && !hasOwnReview(d.target);

export const isTrainingDraft = (d: Draft) => d.target === TRAINING_TARGET;
export const isVaccineDraft = (d: Draft) => d.target === VACCINE_TARGET;

export function fileArgs(id: Id<"scan_inbox">, d: Draft) {
  return {
    id,
    target: d.target ?? "",
    userId: d.personKind === "staff" && d.personId ? (d.personId as Id<"users">) : undefined,
    leadId: d.personKind === "resident" && d.personId ? (d.personId as Id<"leads">) : undefined,
    issuedDate: d.issuedDate || undefined,
    expiryDate: d.expiryDate || undefined,
    certNumber: d.certNumber || undefined,
    issuingBody: d.issuingBody || undefined,
  };
}

/** Filing choices for a person kind; training sheets and vaccine cards only appear for roles that can record them. */
export const targetsFor = (kind: PersonKind | null, opts: { training?: boolean; vaccines?: boolean } = {}): FilingTarget[] =>
  FILING_TARGETS.filter((t) => (!kind || t.person === kind) && (opts.training || t.kind !== "training") && (opts.vaccines || t.kind !== "vaccine"));

export function groupTargets(targets: FilingTarget[]): [string, FilingTarget[]][] {
  const groups = new Map<string, FilingTarget[]>();
  for (const t of targets) groups.set(t.group, [...(groups.get(t.group) ?? []), t]);
  return [...groups.entries()];
}

/** Only licenses and certifications carry an expiration date and number. */
export const showsCertFields = (target: string | null) => targetByKey(target ?? undefined)?.kind === "cert";

export const targetLabel = (key: string | null | undefined) => targetByKey(key ?? undefined)?.label ?? null;
