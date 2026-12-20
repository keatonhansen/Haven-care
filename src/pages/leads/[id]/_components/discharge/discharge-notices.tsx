import { useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "convex/react";
import { FileWarning, Plus } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import NoticeCard from "./notice-card.tsx";
import NoticeDialog from "./notice-dialog.tsx";
import NoticeLetter, { type DischargeNotice } from "./notice-letter.tsx";

/** Transfer/discharge notices for one resident, shown on the Move-Out tab. */
export default function DischargeNotices({ leadId }: { leadId: Id<"leads"> }) {
  const data = useQuery(api.dischargeNotices.listForLead, { leadId });
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState<DischargeNotice | null>(null);

  if (data === undefined) return <Skeleton className="h-32 w-full" />;
  if (data === null) return null;
  const hasActive = data.notices.some((n) => n.status === "active");

  const print = (n: DischargeNotice) => {
    // Render the letter synchronously so the print dialog captures it
    flushSync(() => setPrinting(n));
    window.print();
    setPrinting(null);
  };

  return (
    <Card>
      <CardHeader className="pb-2 pt-4 flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm flex items-center gap-1.5"><FileWarning className="w-4 h-4" />Transfer / Discharge Notice</CardTitle>
        {data.canIssue && !hasActive && (
          <Button size="sm" onClick={() => setOpen(true)} className="cursor-pointer"><Plus className="w-4 h-4" />New notice</Button>
        )}
      </CardHeader>
      <CardContent className="pb-4 space-y-3">
        {data.notices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No notice on file. When the community initiates a move, give written notice at least 30 days ahead with the reason, date, destination, ombudsman contact and the right to request a conference within 5 days.
          </p>
        ) : (
          data.notices.map((n) => <NoticeCard key={n._id} notice={n} canEdit={data.canIssue} onPrint={() => print(n)} />)
        )}
      </CardContent>
      {open && (
        <NoticeDialog leadId={leadId} defaultDeliveredTo={data.defaultDeliveredTo} defaultOmbudsman={data.defaultOmbudsman} onClose={() => setOpen(false)} />
      )}
      {printing && <NoticeLetter notice={printing} facility={data.facility} />}
    </Card>
  );
}
