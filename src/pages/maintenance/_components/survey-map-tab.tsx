import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { ChevronRight, Printer } from "lucide-react";
import type { Level, Requirement } from "@/convex/maintOverviewLogic.ts";
import { Button } from "@/components/ui/button.tsx";
import { exportSectionsPDF } from "@/lib/survey-export.ts";
import { cn } from "@/lib/utils.ts";
import { toast } from "sonner";
import { LEVEL_DOT, LEVEL_TINT, LEVEL_WORD } from "../_lib/overview.ts";

type Props = { requirements: Requirement[]; communityName: string; preparedBy: string };

export default function SurveyMapTab({ requirements, communityName, preparedBy }: Props) {
  const count = (l: Level) => requirements.filter((r) => r.level === l).length;

  const print = async () => {
    try {
      await exportSectionsPDF("Maintenance survey map", `${communityName} · R432-270-25`, [{
        title: "Requirements",
        summary: [`${count("green")} ready`, `${count("amber")} to watch`, `${count("red")} need action`],
        head: ["Rule", "Requirement", "Status", "Detail", "Items"],
        body: requirements.map((r) => [r.rule, r.title, LEVEL_WORD[r.level], r.detail, r.problems.join("; ")]),
        emptyText: "No requirements",
      }], preparedBy, { kicker: "Maintenance documentation" });
    } catch {
      toast.error("Couldn't create the PDF");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["green", "amber", "red"] as const).map((l) => (
          <span key={l} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", LEVEL_TINT[l])}>
            <span className={cn("w-2 h-2 rounded-full", LEVEL_DOT[l])} />{count(l)} {LEVEL_WORD[l].toLowerCase()}
          </span>
        ))}
        <div className="flex-1" />
        <Button size="sm" variant="secondary" onClick={print} className="cursor-pointer"><Printer className="w-4 h-4" />Print PDF</Button>
      </div>

      <ol className="space-y-2">
        {requirements.map((r, i) => (
          <motion.li key={r.key} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03, duration: 0.2, ease: "easeOut" }}>
            <Link to={r.link} className="group flex items-stretch gap-3 rounded-2xl border bg-card p-3 sm:p-4 transition-shadow hover:shadow-md cursor-pointer">
              <span className={cn("w-1.5 rounded-full shrink-0", LEVEL_DOT[r.level])} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">{r.rule}</span>
                  <span className={cn("rounded-md border px-1.5 py-0.5 text-[11px] font-semibold", LEVEL_TINT[r.level])}>{LEVEL_WORD[r.level]}</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-pretty">{r.title}</p>
                <p className="text-xs text-muted-foreground text-pretty">{r.detail}</p>
                {r.problems.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.problems.map((p) => <li key={p} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80 line-clamp-1 max-w-full">{p}</li>)}
                  </ul>
                )}
              </div>
              <ChevronRight className="w-4 h-4 self-center shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}
