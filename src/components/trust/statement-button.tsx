import { useState } from "react";
import { useConvex } from "convex/react";
import { toast } from "sonner";
import { FileDown } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { printStatement } from "@/lib/trust-statement.ts";

/** The current quarter and the 7 before it, newest first. */
function recentQuarters() {
  const now = new Date();
  let y = now.getFullYear();
  let q = Math.floor(now.getMonth() / 3) + 1;
  return Array.from({ length: 8 }, () => {
    const item = { value: `${y}-${q}`, label: `Q${q} ${y}`, year: y, quarter: q };
    q -= 1;
    if (q === 0) { q = 4; y -= 1; }
    return item;
  });
}

export default function StatementButton({ leadId }: { leadId: Id<"leads"> }) {
  const convex = useConvex();
  const [quarters] = useState(recentQuarters);
  // Default to the last completed quarter
  const [value, setValue] = useState(quarters[1].value);
  const [busy, setBusy] = useState(false);

  const print = async () => {
    const q = quarters.find((x) => x.value === value)!;
    setBusy(true);
    try {
      const data = await convex.query(api.trust.quarterStatement, { leadId, year: q.year, quarter: q.quarter });
      if (!data) throw new Error("No access");
      await printStatement(data, q.label);
    } catch {
      toast.error("Couldn't build the statement");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger size="sm" className="w-28 cursor-pointer"><SelectValue /></SelectTrigger>
        <SelectContent>{quarters.map((q) => <SelectItem key={q.value} value={q.value}>{q.label}</SelectItem>)}</SelectContent>
      </Select>
      <Button size="sm" variant="secondary" onClick={print} disabled={busy} className="cursor-pointer">
        {busy ? <Spinner /> : <FileDown className="w-4 h-4" />}Statement
      </Button>
    </div>
  );
}
