import { useState } from "react";
import { cn } from "@/lib/utils.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { FileDown, Sheet } from "lucide-react";
import { exportSectionCSV, exportSectionsPDF, type ReportSection } from "@/lib/survey-export.ts";
import { runPdf } from "@/lib/pdf.ts";

const SCREEN_LIMIT = 200;
// Cell values that should stand out for a surveyor
const FLAG_VALUES = new Set(["Missed", "Late", "Refused", "Held", "OPEN", "EXPIRED", "OVERDUE", "Missing", "Critical", "High", "Poor intake"]);

function cellTone(value: string) {
  const base = value.split(" (")[0];
  if (!FLAG_VALUES.has(base)) return "";
  if (base === "Late" || base === "Held" || base === "High" || base === "Refused" || base === "Poor intake") return "text-amber-700 dark:text-amber-400 font-medium";
  return "text-red-700 dark:text-red-400 font-semibold";
}

type Props = {
  section: ReportSection | undefined;
  subtitle: string;
  preparedBy: string;
  truncated?: boolean;
};

export default function SectionView({ section, subtitle, preparedBy, truncated }: Props) {
  const [showAll, setShowAll] = useState(false);
  if (!section) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
      </div>
    );
  }
  const rows = showAll ? section.body : section.body.slice(0, SCREEN_LIMIT);

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex flex-wrap gap-1.5 min-w-0">
          {section.summary.map((s) => (
            <span key={s} className="text-xs bg-muted text-muted-foreground px-2 py-1 rounded-md">{s}</span>
          ))}
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={() => exportSectionCSV(section)} disabled={section.body.length === 0}>
            <Sheet className="w-4 h-4 mr-1.5" /> CSV
          </Button>
          <Button size="sm" onClick={() => runPdf(() => exportSectionsPDF(section.title, subtitle, [section], preparedBy))}>
            <FileDown className="w-4 h-4 mr-1.5" /> PDF
          </Button>
        </div>
      </div>

      {truncated && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          This report hit its size limit. Narrow the date range or pick one location for a complete export.
        </p>
      )}

      {section.body.length === 0 ? (
        <div className="border rounded-xl bg-card py-10 text-center text-sm text-muted-foreground">{section.emptyText}</div>
      ) : (
        <div className="border rounded-xl bg-card overflow-x-auto">
          <table className="w-full text-xs min-w-[760px]">
            <thead className="bg-muted/50 text-muted-foreground border-b">
              <tr>{section.head.map((h) => <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row, i) => (
                <tr key={i} className="align-top">
                  {row.map((cell, j) => (
                    <td key={j} className={cn("px-3 py-2 whitespace-pre-line max-w-72 break-words", cellTone(cell))}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {section.body.length > SCREEN_LIMIT && !showAll && (
        <div className="text-center">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            Show all {section.body.length} rows (exports always include every row)
          </Button>
        </div>
      )}
    </div>
  );
}
