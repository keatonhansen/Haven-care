import type { Doc } from "@/convex/_generated/dataModel.d.ts";

/** Fields the resident edit form may send to `leads.update`. Anything else on the record is managed elsewhere. */
const EDITABLE_KEYS = [
  "firstName", "lastName", "dateOfBirth", "phone", "email", "address",
  "poaName", "poaPhone", "poaEmail", "poaRelationship",
  "responsiblePartyName", "responsiblePartyRelationship", "responsiblePartyPhone",
  "assignedTo", "unitNumber", "careLevel", "moveInDate", "moveOutDate", "notes",
  "preferredName", "chalkName", "shirtSize", "dietaryRestrictions", "allergies", "hobbies",
  "transportNeeds", "mobilityAids", "primaryPhysician", "insuranceInfo",
  "laundryService", "phoneMount", "tvMount", "campaignId", "nextFollowUpDate",
] as const satisfies readonly (keyof Doc<"leads">)[];

export type EditableLead = Pick<Doc<"leads">, (typeof EDITABLE_KEYS)[number]>;

/** The plain-text fields a profile section can edit with an input box. */
export const TEXT_KEYS = [
  "firstName", "lastName", "dateOfBirth", "phone", "email", "address",
  "poaName", "poaPhone", "poaEmail", "poaRelationship",
  "responsiblePartyName", "responsiblePartyRelationship", "responsiblePartyPhone",
  "unitNumber", "careLevel", "moveInDate", "moveOutDate", "notes",
  "preferredName", "chalkName", "shirtSize", "dietaryRestrictions", "allergies", "hobbies",
  "transportNeeds", "mobilityAids", "primaryPhysician", "insuranceInfo", "nextFollowUpDate",
] as const satisfies readonly (typeof EDITABLE_KEYS)[number][];

export type TextKey = (typeof TEXT_KEYS)[number];

const isTextKey = (k: string): k is TextKey => (TEXT_KEYS as readonly string[]).includes(k);

/** Only the known text fields from a section's draft, ready to send to `leads.update`. */
export function toTextPatch(form: Record<string, string>): Partial<Record<TextKey, string>> {
  const out: Partial<Record<TextKey, string>> = {};
  for (const [k, value] of Object.entries(form)) if (isTextKey(k)) out[k] = value;
  return out;
}

/** A section's saved values as strings, so blank fields edit as empty boxes. */
export function textValues(lead: Doc<"leads">, keys: readonly TextKey[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = lead[k] ?? "";
  return out;
}
