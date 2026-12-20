import { v } from "convex/values";

// Emergency call down list: who gets called, in what order, when something happens.

export const CALL_SECTIONS = [
  { key: "staff", label: "Staff call tree", hint: "Called in order until someone answers" },
  { key: "agency", label: "Posted numbers", hint: "Outside help: emergency services, hospital, utilities" },
] as const;
export type CallSection = (typeof CALL_SECTIONS)[number]["key"];
export const sectionValidator = v.union(...CALL_SECTIONS.map((s) => v.literal(s.key)));

/** Numbers every community posts. Only ones that are the same everywhere. */
export const STANDARD_NUMBERS = [
  { name: "Emergency services", role: "Fire, police, ambulance", phone: "911" },
  { name: "Poison Control", role: "24/7 poison help", phone: "1-800-222-1222" },
] as const;

export const MAX_ENTRIES = 60;

/** Digits a phone link can dial ("+", digits). Null when there aren't enough digits to be a number. */
export function dialable(phone: string): string | null {
  const cleaned = phone.replace(/[^\d+]/g, "");
  return cleaned.replace(/\+/g, "").length >= 3 ? cleaned : null;
}

export function checkEntry(e: { name: string; phone: string }): string | null {
  if (!e.name.trim()) return "Enter a name";
  if (!dialable(e.phone)) return "Enter a phone number";
  return null;
}
