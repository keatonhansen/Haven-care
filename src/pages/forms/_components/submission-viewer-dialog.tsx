import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import { format } from "date-fns";
import { Trash2, User, Calendar, FileText } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { parseFields, parseAnswers, CATEGORY_COLORS, CATEGORY_LABELS } from "../_lib/form-types.ts";
import { cn } from "@/lib/utils.ts";

type Props = {
  submissionId: Id<"form_submissions"> | null;
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
};

export default function SubmissionViewerDialog({ submissionId, open, onClose, isAdmin }: Props) {
  const submission = useQuery(
    api.customForms.getSubmission,
    submissionId ? { id: submissionId } : "skip"
  );
  const deleteSubmission = useMutation(api.customForms.deleteSubmission);

  const handleDelete = async () => {
    if (!submissionId) return;
    try {
      await deleteSubmission({ id: submissionId });
      toast.success("Submission deleted");
      onClose();
    } catch {
      toast.error("Failed to delete submission");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b shrink-0">
          <DialogTitle>Submission Details</DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {submission === undefined && (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          )}

          {submission === null && (
            <p className="text-muted-foreground text-sm">Submission not found.</p>
          )}

          {submission && (
            <>
              {/* Meta */}
              <div className="bg-muted/40 rounded-lg p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-muted-foreground" />
                  <span className="font-medium text-sm">{submission.form?.title ?? "Deleted Form"}</span>
                  {submission.form && (
                    <Badge className={cn("text-xs", CATEGORY_COLORS[submission.form.category])}>
                      {CATEGORY_LABELS[submission.form.category]}
                    </Badge>
                  )}
                </div>
                {submission.leadName && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <User className="w-3.5 h-3.5" />
                    Resident: <span className="text-foreground font-medium">{submission.leadName}</span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <User className="w-3.5 h-3.5" />
                  Submitted by: <span className="text-foreground">{submission.submitterName}</span>
                </div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="w-3.5 h-3.5" />
                  {format(new Date(submission.submittedAt), "MMM d, yyyy 'at' h:mm a")}
                </div>
              </div>

              {/* Answers */}
              {submission.form && (() => {
                const fields = parseFields(submission.form.fields);
                const answers = parseAnswers(submission.answers);
                return (
                  <div className="space-y-4">
                    {fields.map((field) => {
                      const val = answers[field.id];
                      return (
                        <div key={field.id} className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                            {field.label}
                            {field.required && <span className="text-red-700 ml-0.5">*</span>}
                          </p>
                          <div className="text-sm">
                            {val === undefined || val === "" || (Array.isArray(val) && val.length === 0) ? (
                              <span className="text-muted-foreground italic">— not answered —</span>
                            ) : field.type === "checkbox" ? (
                              <Badge variant={val ? "default" : "secondary"}>
                                {val ? "Yes" : "No"}
                              </Badge>
                            ) : Array.isArray(val) ? (
                              <div className="flex flex-wrap gap-1">
                                {val.map((v) => (
                                  <Badge key={v} variant="secondary" className="text-xs">{v}</Badge>
                                ))}
                              </div>
                            ) : (
                              <p className="leading-relaxed">{String(val)}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Notes */}
              {submission.notes && (
                <div className="space-y-1 border-t pt-4">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Notes</p>
                  <p className="text-sm">{submission.notes}</p>
                </div>
              )}

              {/* Delete */}
              {isAdmin && (
                <div className="border-t pt-4 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-700 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"
                    onClick={handleDelete}
                  >
                    <Trash2 className="w-4 h-4 mr-1.5" />
                    Delete Submission
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
