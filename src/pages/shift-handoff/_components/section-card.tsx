import { useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { STATUS_TONES, type StatusTone } from "@/lib/status-tones.ts";
import { cn } from "@/lib/utils.ts";
import type { HandoffItem, HandoffSection } from "../_lib/sections.ts";

const ITEM_TONE: Record<HandoffItem["tone"], StatusTone> = { red: "critical", amber: "warning", neutral: "info" };
const PREVIEW = 6;

type Props = { section: HandoffSection; icon: LucideIcon };

export default function SectionCard({ section, icon: Icon }: Props) {
  const [expanded, setExpanded] = useState(false);
  const count = section.items.length;
  const tone: StatusTone | null = count === 0 ? null : section.items.some((i) => i.tone === "red") ? "critical" : "warning";
  const shown = expanded ? section.items : section.items.slice(0, PREVIEW);

  return (
    <Card className="py-4 gap-3 break-inside-avoid">
      <div className="px-4 flex items-center gap-2.5">
        <div className={cn("rounded-lg p-1.5", tone ? cn(STATUS_TONES[tone].soft, "border-0") : "bg-muted")}>
          <Icon className={cn("w-4 h-4", tone ? STATUS_TONES[tone].icon : "text-muted-foreground")} />
        </div>
        <h2 className="font-semibold flex-1">{section.title}</h2>
        <span className={cn("text-sm font-semibold tabular-nums", count ? "text-foreground" : "text-muted-foreground")}>{count}</span>
      </div>
      <CardContent className="px-4">
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">{section.emptyText}</p>
        ) : (
          <ul className="divide-y">
            {shown.map((item) => (
              <li key={item.key} className="py-2 flex gap-2.5">
                <span className={cn("mt-1.5 w-2 h-2 rounded-full shrink-0", STATUS_TONES[ITEM_TONE[item.tone]].dot)} />
                <div className="min-w-0">
                  <p className="text-sm font-medium break-words">{item.title}</p>
                  {item.detail && <p className="text-sm text-muted-foreground break-words">{item.detail}</p>}
                  {item.meta && <p className="text-xs text-muted-foreground break-words">{item.meta}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {count > PREVIEW && (
          <Button variant="ghost" size="sm" onClick={() => setExpanded((e) => !e)} className="mt-1 cursor-pointer">
            <ChevronDown className={cn("w-4 h-4 mr-1 transition-transform", expanded && "rotate-180")} />
            {expanded ? "Show less" : `Show all ${count}`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
