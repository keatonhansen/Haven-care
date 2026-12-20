// Pure rules for the resident belongings inventory, shared by the backend and the forms.

export const CATEGORIES = [
  "clothing", "jewelry", "electronics", "furniture", "mobility", "medical", "documents", "keepsakes", "other",
] as const;
export type BelongingCategory = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<BelongingCategory, string> = {
  clothing: "Clothing",
  jewelry: "Jewelry & watches",
  electronics: "Electronics",
  furniture: "Furniture",
  mobility: "Mobility aids",
  medical: "Glasses, hearing aids & dentures",
  documents: "Documents & cards",
  keepsakes: "Photos & keepsakes",
  other: "Other",
};

/** Where an item stands. Anything other than in_room is a move-out outcome. */
export const STATUSES = ["in_room", "returned", "donated", "discarded", "missing"] as const;
export type BelongingStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<BelongingStatus, string> = {
  in_room: "In room",
  returned: "Returned to family",
  donated: "Donated",
  discarded: "Discarded",
  missing: "Missing",
};

export const ACK_KINDS = ["move_in", "update", "move_out"] as const;
export type AckKind = (typeof ACK_KINDS)[number];

export const ACK_LABELS: Record<AckKind, string> = {
  move_in: "Move-in inventory",
  update: "Inventory update",
  move_out: "Move-out review",
};

export const LIMITS = { item: 80, description: 300, note: 200, signer: 80, relationship: 40, quantity: 999 } as const;
/** Most entries one resident's inventory holds. */
export const MAX_ITEMS = 500;

export type ItemInput = { item: string; description?: string; quantity: number; valueCents?: number; category: string };

export const isCategory = (c: string): c is BelongingCategory => (CATEGORIES as readonly string[]).includes(c);

/** First problem with an item, or null when it's fine. */
export function validateItem(input: ItemInput): string | null {
  const name = input.item.trim();
  if (!name) return "Name the item";
  if (name.length > LIMITS.item) return `Keep the item name under ${LIMITS.item} characters`;
  if ((input.description?.trim().length ?? 0) > LIMITS.description) return `Keep the description under ${LIMITS.description} characters`;
  if (!isCategory(input.category)) return "Pick a category";
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > LIMITS.quantity) return "Quantity must be a whole number from 1 to 999";
  if (input.valueCents !== undefined && (!Number.isInteger(input.valueCents) || input.valueCents < 0 || input.valueCents > 100_000_000)) {
    return "Enter a value between $0 and $1,000,000";
  }
  return null;
}

export function validateAck(input: { signerName: string; relationship: string }): string | null {
  const name = input.signerName.trim();
  if (!name) return "Enter who is acknowledging the list";
  if (name.length > LIMITS.signer) return "That name is too long";
  if (!input.relationship.trim()) return "Say how they're related to the resident";
  if (input.relationship.trim().length > LIMITS.relationship) return "Keep the relationship short";
  return null;
}

type Countable = { _id: string; quantity: number; valueCents?: number; status: BelongingStatus };

export function summarize(items: Countable[]) {
  let pieces = 0;
  let valueCents = 0;
  let inRoom = 0;
  let missing = 0;
  for (const i of items) {
    pieces += i.quantity;
    valueCents += i.valueCents ?? 0;
    if (i.status === "in_room") inRoom++;
    if (i.status === "missing") missing++;
  }
  return { entries: items.length, pieces, valueCents, inRoom, reviewed: items.length - inRoom, missing };
}

/**
 * A stable signature of the list's contents. An acknowledgment stores it, so we can tell
 * when items were added, removed, re-valued or reviewed after someone signed off.
 */
export function fingerprint(items: (Countable & { item: string })[]): string {
  return items
    .map((i) => `${i._id}:${i.item.trim().toLowerCase()}:${i.quantity}:${i.valueCents ?? ""}:${i.status}`)
    .sort()
    .join("|");
}

/** The acknowledgment that fits the resident's situation. */
export function suggestedAckKind(stage: string, hasPriorAck: boolean): AckKind {
  if (stage === "moved_out") return "move_out";
  return hasPriorAck ? "update" : "move_in";
}
