import { useMemo } from "react";
import { plural } from "@/lib/plural.ts";
import { Download, FileText, PackageCheck } from "lucide-react";
import type { SupplyRow } from "@/convex/supplies.ts";
import { SUPPLY_CATEGORIES } from "@/convex/supplyLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { exportSectionCSV, exportSectionsPDF, type ReportSection } from "@/lib/survey-export.ts";
import { runPdf } from "@/lib/pdf.ts";

const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD" });
const NO_SUPPLIER = "No supplier set";

/** Items below par grouped by supplier, with CSV / PDF export for sending an order. */
export default function ReorderList({ items, locationName, preparedBy }: { items: SupplyRow[]; locationName: string; preparedBy: string }) {
  const groups = useMemo(() => {
    const map = new Map<string, SupplyRow[]>();
    for (const i of items.filter((x) => x.suggested > 0)) {
      const key = i.vendorName ?? NO_SUPPLIER;
      map.set(key, [...(map.get(key) ?? []), i]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === NO_SUPPLIER ? 1 : b === NO_SUPPLIER ? -1 : a.localeCompare(b)));
  }, [items]);

  const sections: ReportSection[] = groups.map(([vendor, rows]) => {
    const total = rows.reduce((s, r) => s + (r.unitCost ?? 0) * r.suggested, 0);
    return {
      title: `Reorder - ${vendor}`,
      summary: [`${locationName}`, plural(rows.length, "item"), total ? `Estimated ${money(total)}` : "No costs entered"],
      head: ["Item", "Supplier #", "Category", "On hand", "Par", "Order qty", "Unit", "Unit cost", "Line total"],
      body: rows.map((r) => [
        r.name, r.vendorItemNumber ?? "", SUPPLY_CATEGORIES[r.category], String(r.onHand), String(r.parLevel),
        String(r.suggested), r.unit, r.unitCost !== undefined ? money(r.unitCost) : "", r.unitCost !== undefined ? money(r.unitCost * r.suggested) : "",
      ]),
      emptyText: "Nothing to order",
    };
  });

  if (groups.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><PackageCheck /></EmptyMedia>
          <EmptyTitle>Nothing to reorder</EmptyTitle>
          <EmptyDescription>Every item is at or above its par level.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const exportAllCSV = () => exportSectionCSV({
    ...sections[0],
    title: `Reorder list ${locationName}`,
    head: ["Supplier", ...sections[0].head],
    body: groups.flatMap(([vendor], gi) => sections[gi].body.map((row) => [vendor, ...row])),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 justify-end">
        <Button variant="secondary" onClick={exportAllCSV} className="cursor-pointer"><Download className="w-4 h-4" />Spreadsheet</Button>
        <Button
          variant="secondary"
          className="cursor-pointer"
          onClick={() => runPdf(() => exportSectionsPDF("Supply reorder list", locationName, sections, preparedBy, { kicker: "Purchasing", continuous: true }))}
        >
          <FileText className="w-4 h-4" />PDF
        </Button>
      </div>
      {groups.map(([vendor, rows], gi) => (
        <Card key={vendor} className="py-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-muted/40">
            <div>
              <p className="font-semibold">{vendor}</p>
              <p className="text-xs text-muted-foreground">{sections[gi].summary.slice(1).join(" · ")}</p>
            </div>
            <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => exportSectionCSV(sections[gi])}>
              <Download className="w-4 h-4" />CSV
            </Button>
          </div>
          <CardContent className="px-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="text-left font-medium px-4 py-2">Item</th>
                    <th className="text-right font-medium px-3 py-2">On hand</th>
                    <th className="text-right font-medium px-3 py-2">Par</th>
                    <th className="text-right font-medium px-4 py-2">Order</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r._id} className="border-b last:border-0">
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{r.name}</p>
                        {r.vendorItemNumber && <p className="text-xs text-muted-foreground">#{r.vendorItemNumber}</p>}
                      </td>
                      <td className="text-right px-3 tabular-nums">{r.onHand}</td>
                      <td className="text-right px-3 tabular-nums text-muted-foreground">{r.parLevel}</td>
                      <td className="text-right px-4 tabular-nums font-semibold">{r.suggested} {r.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
