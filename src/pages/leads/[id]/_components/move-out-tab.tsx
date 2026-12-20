import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { toast } from "sonner";
import { CheckSquare, Square, Bell, CheckCircle2, AlertTriangle } from "lucide-react";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils.ts";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import MedReturnsCard from "./med-oversight/med-returns-card.tsx";
import DischargeNotices from "./discharge/discharge-notices.tsx";
import BelongingsMoveOutCard from "./belongings/move-out-card.tsx";

interface Props {
  leadId: Id<"leads">;
  poaName: string;
  onOpenBelongings: () => void;
}

type ChecklistKey =
  | "roomInspectionDone"
  | "keysReturned"
  | "finalBillSent"
  | "finalBillPaid"
  | "releaseFormSigned"
  | "medicalRecordsTransferred"
  | "belongingsRemoved"
  | "roomCleaned";

const CHECKLIST_ITEMS: { key: ChecklistKey; label: string; section: string; noteKey?: string }[] = [
  { key: "roomInspectionDone", label: "Room inspection completed", section: "Room", noteKey: "roomConditionNotes" },
  { key: "keysReturned", label: "Keys / fob / access cards returned", section: "Room", noteKey: "keysNotes" },
  { key: "belongingsRemoved", label: "Personal belongings removed", section: "Room", noteKey: "belongingsNotes" },
  { key: "roomCleaned", label: "Room cleaned & reset", section: "Room", noteKey: "housekeepingNotes" },
  { key: "finalBillSent", label: "Final invoice sent to resident / POA", section: "Billing", noteKey: "billingNotes" },
  { key: "finalBillPaid", label: "Final balance paid / resolved", section: "Billing" },
  { key: "releaseFormSigned", label: "Release of liability signed", section: "Documents", noteKey: "documentsNotes" },
  { key: "medicalRecordsTransferred", label: "Medical records transferred / archived", section: "Documents" },
];

const SECTIONS = ["Room", "Billing", "Documents"];

export default function MoveOutTab({ leadId, poaName, onOpenBelongings }: Props) {
  const checklist = useQuery(api.moveOut.getChecklist, { leadId });
  const upsert = useMutation(api.moveOut.upsertChecklist);
  const markComplete = useMutation(api.moveOut.markComplete);
  const sendNotifs = useMutation(api.moveOut.sendMoveOutNotifications);

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [sendingNotifs, setSendingNotifs] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [moveOutReason, setMoveOutReason] = useState("");

  if (checklist === undefined) return <Skeleton className="h-40 w-full" />;

  const val = (key: ChecklistKey) => checklist?.[key] ?? false;
  const noteVal = (key: string) => notes[key] ?? (checklist as Record<string, unknown>)?.[key] as string ?? "";

  async function toggle(key: ChecklistKey) {
    setSaving(true);
    try {
      await upsert({ leadId, [key]: !val(key) });
    } catch {
      toast.error("Failed to update");
    } finally {
      setSaving(false);
    }
  }

  async function saveNote(noteKey: string, value: string) {
    try {
      await upsert({ leadId, [noteKey]: value });
    } catch {
      toast.error("Failed to save note");
    }
  }

  async function handleComplete() {
    setCompleting(true);
    try {
      await markComplete({ leadId });
      toast.success("Move-out checklist marked complete");
    } catch {
      toast.error("Failed to mark complete");
    } finally {
      setCompleting(false);
    }
  }

  async function handleSendNotifications() {
    setSendingNotifs(true);
    try {
      await sendNotifs({ leadId });
      toast.success("Move-out notifications sent to all staff");
    } catch {
      toast.error("Failed to send notifications");
    } finally {
      setSendingNotifs(false);
    }
  }

  const totalItems = CHECKLIST_ITEMS.length;
  const doneItems = CHECKLIST_ITEMS.filter((i) => val(i.key)).length;
  const progressPct = Math.round((doneItems / totalItems) * 100);
  const allDone = doneItems === totalItems;

  return (
    <div className="space-y-4">
      <DischargeNotices leadId={leadId} />

      {/* Progress header */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              {allDone ? (
                <CheckCircle2 className="w-4 h-4 text-green-700" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700" />
              )}
              <span className="text-sm font-medium">
                Move-Out Checklist — {doneItems} / {totalItems} complete
              </span>
            </div>
            <Badge variant="secondary" className={cn(allDone ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-700")}>
              {progressPct}%
            </Badge>
          </div>
          {/* Progress bar */}
          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
            <div
              className={cn("h-full rounded-full transition-all", allDone ? "bg-green-500" : "bg-amber-500")}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {checklist?.completedAt && (
            <p className="text-xs text-muted-foreground mt-2">
              Marked complete: {format(parseISO(checklist.completedAt), "MMM d, yyyy h:mm a")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Checklist sections */}
      {SECTIONS.map((section) => {
        const sectionItems = CHECKLIST_ITEMS.filter((i) => i.section === section);
        return (
          <Card key={section}>
            <CardHeader className="pb-2 pt-4">
              <CardTitle className="text-sm">{section}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pb-4">
              {sectionItems.map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <button
                    onClick={() => toggle(item.key)}
                    disabled={saving}
                    className="flex items-center gap-2.5 w-full text-left cursor-pointer group"
                  >
                    {val(item.key) ? (
                      <CheckSquare className="w-4 h-4 text-green-700 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-muted-foreground shrink-0 group-hover:text-foreground" />
                    )}
                    <span className={cn("text-sm", val(item.key) && "line-through text-muted-foreground")}>
                      {item.label}
                    </span>
                  </button>
                  {item.noteKey && val(item.key) && (
                    <Textarea
                      className="text-xs ml-6 h-14"
                      placeholder="Add notes (optional)..."
                      value={noteVal(item.noteKey)}
                      onChange={(e) => setNotes((n) => ({ ...n, [item.noteKey!]: e.target.value }))}
                      onBlur={(e) => saveNote(item.noteKey!, e.target.value)}
                    />
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })}

      <BelongingsMoveOutCard leadId={leadId} onOpen={onOpenBelongings} />

      <MedReturnsCard leadId={leadId} poaName={poaName} />

      {/* Move-out reason */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm">Move-Out Reason</CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <Textarea
            placeholder="e.g. Transferred to memory care, passed away, moved closer to family..."
            rows={3}
            value={moveOutReason || checklist?.moveOutReason || ""}
            onChange={(e) => setMoveOutReason(e.target.value)}
            onBlur={(e) => upsert({ leadId, moveOutReason: e.target.value })}
          />
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          variant="secondary"
          onClick={handleSendNotifications}
          disabled={sendingNotifs || !!checklist?.notificationsSent}
          className="gap-2 cursor-pointer"
        >
          <Bell className="w-4 h-4" />
          {checklist?.notificationsSent ? "Notifications Sent" : sendingNotifs ? "Sending..." : "Notify All Departments"}
        </Button>
        {checklist?.notificationsSentAt && (
          <span className="text-xs text-muted-foreground self-center">
            Sent {format(parseISO(checklist.notificationsSentAt), "MMM d, h:mm a")}
          </span>
        )}
        <Button
          onClick={handleComplete}
          disabled={completing || !!checklist?.completedAt}
          className={cn("gap-2 cursor-pointer sm:ml-auto", allDone ? "bg-green-700 hover:bg-green-700 text-white" : "")}
        >
          <CheckCircle2 className="w-4 h-4" />
          {checklist?.completedAt ? "Checklist Completed" : completing ? "Saving..." : "Mark Checklist Complete"}
        </Button>
      </div>
    </div>
  );
}
