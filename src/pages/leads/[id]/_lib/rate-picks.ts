import { sumRates } from "@/convex/chargeLogic.ts";

export type RatePicks = {
  apartment?: string;
  careLevel?: string;
  medLevel?: string;
  incontinenceLevel?: string;
  addons?: string[];
};

type PriceRow = { name: string; minCents: number };

/** Turn rate card picks into the room / care / other amounts (dollars) a monthly rate stores. */
export function pricesFromPicks(rows: PriceRow[], p: RatePicks) {
  const addons = p.addons ?? [];
  return {
    roomRate: sumRates(rows, [p.apartment]) / 100,
    careRate: sumRates(rows, [p.careLevel, p.medLevel, p.incontinenceLevel]) / 100,
    otherRate: sumRates(rows, addons) / 100,
    otherLabel: addons.join(", "),
  };
}
