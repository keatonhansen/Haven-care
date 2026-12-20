import { v } from "convex/values";

/** The parts of a resident's life story, in the order staff and family see them. */
export const SECTIONS = [
  { key: "whatMatters", label: "What matters most to me", hint: "The people, values and things that matter most right now" },
  { key: "history", label: "My life story", hint: "Where they grew up, work, service, places lived, proud moments" },
  { key: "family", label: "Family and important people", hint: "Spouse, children, grandchildren, friends, pets, and their names" },
  { key: "routines", label: "My daily routine", hint: "When they like to wake, eat, bathe and go to bed; morning and evening habits" },
  { key: "hobbies", label: "Hobbies and interests", hint: "Things they love to do, watch, read or talk about" },
  { key: "favorites", label: "Favorite foods, music and things", hint: "Foods, songs, shows, colors, sports teams" },
  { key: "comforts", label: "What comforts me", hint: "What helps when they are worried, sad or unsettled" },
  { key: "dislikes", label: "Things that upset me", hint: "Topics, noises, situations or care approaches to avoid" },
  { key: "faith", label: "Faith and traditions", hint: "Religious practices, holidays and cultural traditions" },
] as const;

export type SectionKey = (typeof SECTIONS)[number]["key"];
export type StorySections = Partial<Record<SectionKey, string>>;

export const SECTION_LABELS = Object.fromEntries(SECTIONS.map((s) => [s.key, s.label])) as Record<SectionKey, string>;

/** Sections printed on the short "Know me" card, most useful at the bedside first. */
export const KNOW_ME_SECTIONS: SectionKey[] = ["whatMatters", "routines", "comforts", "dislikes", "hobbies", "favorites"];

export const LIMITS = { preferredName: 60, section: 2000, suggestion: 1000, reviewNote: 300 } as const;
/** A family member can have this many suggestions waiting at once, to keep the review queue sane. */
export const MAX_PENDING_PER_FAMILY = 10;

const opt = v.optional(v.string());
export const sectionsValidator = v.object({
  whatMatters: opt, history: opt, family: opt, routines: opt, hobbies: opt,
  favorites: opt, comforts: opt, dislikes: opt, faith: opt,
});
export const sectionKeyValidator = v.union(
  v.literal("whatMatters"), v.literal("history"), v.literal("family"), v.literal("routines"), v.literal("hobbies"),
  v.literal("favorites"), v.literal("comforts"), v.literal("dislikes"), v.literal("faith"),
);

/** Trims every section and drops the empty ones so blank fields don't print. */
export function cleanSections(sections: StorySections): StorySections {
  const out: StorySections = {};
  for (const { key } of SECTIONS) {
    const text = sections[key]?.trim();
    if (text) out[key] = text;
  }
  return out;
}

export function validateStory(preferredName: string | undefined, sections: StorySections): string | null {
  if ((preferredName?.trim().length ?? 0) > LIMITS.preferredName) {
    return `Preferred name must be ${LIMITS.preferredName} characters or fewer`;
  }
  for (const { key, label } of SECTIONS) {
    if ((sections[key]?.trim().length ?? 0) > LIMITS.section) {
      return `"${label}" must be ${LIMITS.section} characters or fewer`;
    }
  }
  return null;
}

export function validateSuggestion(text: string): string | null {
  const t = text.trim();
  if (!t) return "Please write something to share";
  if (t.length > LIMITS.suggestion) return `Please keep it under ${LIMITS.suggestion} characters`;
  return null;
}

/** Approved family text is added below what staff already wrote, never replacing it. */
export function mergeSuggestion(existing: string | undefined, text: string): { text: string } | { error: string } {
  const addition = text.trim();
  const merged = existing?.trim() ? `${existing.trim()}\n\n${addition}` : addition;
  if (merged.length > LIMITS.section) {
    return { error: "This section is full. Edit the story to make room, then approve again." };
  }
  return { text: merged };
}

/** The bedside card: only filled-in sections, in card order, each cut to a short preview. */
export function knowMeLines(sections: StorySections, maxChars = 220): { key: SectionKey; label: string; text: string }[] {
  return KNOW_ME_SECTIONS.flatMap((key) => {
    const text = sections[key]?.trim();
    if (!text) return [];
    const short = text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
    return [{ key, label: SECTION_LABELS[key], text: short }];
  });
}

export function filledCount(sections: StorySections): number {
  return SECTIONS.filter(({ key }) => !!sections[key]?.trim()).length;
}
