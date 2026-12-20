import { format } from "date-fns";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { CARRIER_LABELS, KIND_LABELS } from "@/convex/packageLogLogic.ts";

export type PackageItem = Doc<"package_logs">;

export const dateTimeOf = (iso: string) => format(new Date(iso), "MMM d, h:mm a");

/** "Package · UPS" or "3 × Mail · USPS" */
export const itemTitle = (p: Pick<PackageItem, "kind" | "carrier" | "pieces">) =>
  `${p.pieces > 1 ? `${p.pieces} × ` : ""}${KIND_LABELS[p.kind]} · ${CARRIER_LABELS[p.carrier]}`;

export const waitingLabel = (days: number) => (days === 0 ? "Today" : days === 1 ? "1 day" : `${days} days`);

export type ResidentGroup = { leadId: PackageItem["leadId"]; residentName: string; unitNumber?: string; items: PackageItem[] };

/** Waiting items grouped by resident, residents with the oldest item first. */
export function groupByResident(items: PackageItem[]): ResidentGroup[] {
  const groups = new Map<string, ResidentGroup>();
  for (const item of items) {
    const g = groups.get(item.leadId) ?? { leadId: item.leadId, residentName: item.residentName, unitNumber: item.unitNumber, items: [] };
    g.items.push(item);
    groups.set(item.leadId, g);
  }
  const list = [...groups.values()];
  for (const g of list) g.items.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  return list.sort((a, b) => a.items[0].receivedAt.localeCompare(b.items[0].receivedAt));
}
