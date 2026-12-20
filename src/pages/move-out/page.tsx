import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { CheckCircle2, Circle, LogOut, FileDown } from "lucide-react";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { useNavigate } from "react-router-dom";

const CHECKLIST_LABELS: Record<string, string> = {
  roomInspectionDone: "Room Inspection",
  keysReturned: "Keys Returned",
  finalBillSent: "Final Bill Sent",
  finalBillPaid: "Final Bill Paid",
  releaseFormSigned: "Release Form Signed",
  medicalRecordsTransferred: "Medical Records Transferred",
  belongingsRemoved: "Belongings Removed",
  roomCleaned: "Room Cleaned",
};

const CHECKLIST_KEYS = Object.keys(CHECKLIST_LABELS);

type ChecklistDoc = {
  roomInspectionDone?: boolean;
  keysReturned?: boolean;
  finalBillSent?: boolean;
  finalBillPaid?: boolean;
  releaseFormSigned?: boolean;
  medicalRecordsTransferred?: boolean;
  belongingsRemoved?: boolean;
  roomCleaned?: boolean;
  moveOutReason?: string;
  notificationsSent?: boolean;
  notificationsSentAt?: string;
  completedAt?: string;
};

function exportCSV(data: { lead: { firstName: string; lastName: string; unitNumber?: string; moveOutDate?: string }; checklist: ChecklistDoc | null }[]) {
  const headers = [
    "Resident",
    "Unit",
    "Move-Out Date",
    ...Object.values(CHECKLIST_LABELS),
    "Reason",
    "Notifications Sent",
    "Checklist Complete",
  ];
  const rows = data.map(({ lead, checklist }) => [
    `${lead.firstName} ${lead.lastName}`,
    lead.unitNumber ?? "",
    lead.moveOutDate ?? "",
    ...CHECKLIST_KEYS.map((k) => (checklist?.[k as keyof ChecklistDoc] ? "Yes" : "No")),
    checklist?.moveOutReason ?? "",
    checklist?.notificationsSent ? "Yes" : "No",
    checklist?.completedAt ? format(parseISO(checklist.completedAt), "MMM d, yyyy") : "",
  ]);
  const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `move-out-report-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function MoveOutPage() {
  const navigate = useNavigate();
  const moveOuts = useQuery(api.moveOut.listMoveOuts, {});

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <LogOut className="w-5 h-5 text-primary" />
            <div>
              <h1 className="text-xl font-semibold">Move-Out Report</h1>
              <p className="text-sm text-muted-foreground">All archived move-out records</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => moveOuts && exportCSV(moveOuts)}
            disabled={!moveOuts || moveOuts.length === 0}
            className="gap-1.5 cursor-pointer"
          >
            <FileDown className="w-4 h-4" /> Export CSV
          </Button>
        </div>

        {/* Summary cards */}
        {moveOuts === undefined ? (
          <div className="grid grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <Card>
              <CardContent className="pt-4 pb-4">
                <p className="text-2xl font-bold">{moveOuts.length}</p>
                <p className="text-sm text-muted-foreground">Total Move-Outs</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-4">
                <p className="text-2xl font-bold text-green-700">
                  {moveOuts.filter((m) => m.checklist?.completedAt).length}
                </p>
                <p className="text-sm text-muted-foreground">Checklists Complete</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4 pb-4">
                <p className="text-2xl font-bold text-amber-700">
                  {moveOuts.filter((m) => !m.checklist?.completedAt).length}
                </p>
                <p className="text-sm text-muted-foreground">Pending</p>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Table */}
        {moveOuts === undefined ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
          </div>
        ) : moveOuts.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <LogOut className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p>No move-outs on record yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {moveOuts.map(({ lead, checklist }) => {
              const done = CHECKLIST_KEYS.filter((k) => checklist?.[k as keyof ChecklistDoc]).length;
              const total = CHECKLIST_KEYS.length;
              const pct = Math.round((done / total) * 100);
              return (
                <Card
                  key={lead._id}
                  className="cursor-pointer hover:bg-muted/30 transition-colors"
                  onClick={() => navigate(`/leads/${lead._id}`)}
                >
                  <CardContent className="pt-4 pb-4">
                    <div className="flex items-start gap-4 flex-wrap">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium">{lead.firstName} {lead.lastName}</p>
                          {lead.unitNumber && (
                            <Badge variant="secondary" className="text-xs">Unit {lead.unitNumber}</Badge>
                          )}
                          {checklist?.completedAt ? (
                            <Badge className="text-xs bg-green-100 text-green-800">Complete</Badge>
                          ) : (
                            <Badge className="text-xs bg-amber-100 text-amber-700">In Progress</Badge>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          Moved out: {lead.moveOutDate ? format(parseISO(lead.moveOutDate), "MMM d, yyyy") : "date not set"}
                          {checklist?.moveOutReason && ` · ${checklist.moveOutReason}`}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-medium">{done}/{total} items</p>
                        <div className="w-28 h-1.5 bg-muted rounded-full mt-1 overflow-hidden">
                          <div
                            className={cn("h-full rounded-full", pct === 100 ? "bg-green-500" : "bg-amber-400")}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Checklist item status row */}
                    <div className="flex flex-wrap gap-2 mt-3">
                      {CHECKLIST_KEYS.map((k) => {
                        const isDone = !!(checklist?.[k as keyof ChecklistDoc]);
                        return (
                          <div key={k} className={cn("flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded", isDone ? "text-green-700 bg-green-50" : "text-muted-foreground bg-muted")}>
                            {isDone ? <CheckCircle2 className="w-3 h-3" /> : <Circle className="w-3 h-3" />}
                            {CHECKLIST_LABELS[k]}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function MoveOutPageWrapper() {
  return (
    <Authenticated>
      <MoveOutPage />
    </Authenticated>
  );
}
