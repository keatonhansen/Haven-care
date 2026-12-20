// Pure rules for the visitor sign-in log, shared by the backend and the forms.

export const VISIT_REASONS = ["family", "friend", "healthcare", "vendor", "tour", "volunteer", "other"] as const;
export type VisitReason = (typeof VISIT_REASONS)[number];

export const REASON_LABELS: Record<VisitReason, string> = {
  family: "Family visit",
  friend: "Friend visit",
  healthcare: "Healthcare provider",
  vendor: "Vendor or contractor",
  tour: "Tour",
  volunteer: "Volunteer",
  other: "Other",
};

export const LIMITS = { name: 80, phone: 30, visiting: 80, notes: 300 } as const;
/** Most visitors the "in the building" list will hold at one community. */
export const MAX_IN_BUILDING = 300;

export type SignInInput = {
  visitorName: string;
  phone?: string;
  reason: string;
  leadId?: string;
  visitingName?: string;
  notes?: string;
};

export const isReason = (r: string): r is VisitReason => (VISIT_REASONS as readonly string[]).includes(r);

/** First problem with a sign-in, or null when it's fine. */
export function validateSignIn(input: SignInInput): string | null {
  const name = input.visitorName.trim();
  if (!name) return "Enter the visitor's name";
  if (name.length > LIMITS.name) return `Keep the name under ${LIMITS.name} characters`;
  if ((input.phone?.trim().length ?? 0) > LIMITS.phone) return "That phone number is too long";
  if (!isReason(input.reason)) return "Pick a reason for the visit";
  if (!input.leadId && !input.visitingName?.trim()) return "Say who they're here to see";
  if ((input.visitingName?.trim().length ?? 0) > LIMITS.visiting) return "Keep who they're visiting short";
  if ((input.notes?.trim().length ?? 0) > LIMITS.notes) return `Keep notes under ${LIMITS.notes} characters`;
  return null;
}

/** Comparable form of a name so "jane  SMITH" matches "Jane Smith". */
export const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/** "Jane Smith" → "Jane S." for the lobby tablet, so full names aren't on public display. */
export function publicName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? "";
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/** Signed in before today's local midnight: probably forgot to sign out. */
export const isStale = (signedInAt: string, startOfTodayIso: string) => signedInAt < startOfTodayIso;
