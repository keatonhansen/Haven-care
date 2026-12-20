import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import type { DocumentType } from "@/lib/document-types.ts";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { toast } from "sonner";
import { Send, CheckCircle2, Clock, Copy } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";

interface Props {
  docType: DocumentType;
  lead: Doc<"leads">;
  onClose: () => void;
}

export default function SendSignDialog({ docType, lead, onClose }: Props) {
  const createRequest = useMutation(api.signRequests.create);
  const signRequests = useQuery(api.signRequests.listForLead, { leadId: lead._id });

  const [recipientName, setRecipientName] = useState(lead.poaName ?? "");
  const [recipientEmail, setRecipientEmail] = useState(lead.poaEmail ?? "");
  const [senderEmail, setSenderEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sentToken, setSentToken] = useState<string | null>(null);

  // Filter requests for this specific doc type
  const docRequests = signRequests?.filter((r) => r.docType === docType.key) ?? [];

  const signingUrl = sentToken
    ? `${window.location.origin}/sign/${sentToken}`
    : null;

  const handleSend = async () => {
    if (!recipientName.trim() || !recipientEmail.trim()) {
      toast.error("Recipient name and email are required");
      return;
    }
    if (!senderEmail.trim()) {
      toast.error("Sender email is required. Make sure it is verified in the Emails tab.");
      return;
    }
    setSending(true);
    try {
      const token = await createRequest({
        leadId: lead._id,
        docType: docType.key,
        docLabel: docType.label,
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        residentName: `${lead.firstName} ${lead.lastName}`,
        senderEmail: senderEmail.trim(),
      });
      setSentToken(token);
      toast.success("Signature request sent!");
    } catch {
      toast.error("Failed to send signature request");
    } finally {
      setSending(false);
    }
  };

  const copyLink = (token: string) => {
    const url = `${window.location.origin}/sign/${token}`;
    void navigator.clipboard.writeText(url);
    toast.success("Link copied to clipboard");
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Send for Signature</DialogTitle>
          <p className="text-sm text-muted-foreground">{docType.label}</p>
        </DialogHeader>

        {sentToken ? (
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-3 p-4 rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800">
              <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" />
              <div>
                <p className="font-medium text-green-800 dark:text-green-300 text-sm">
                  Signature request sent!
                </p>
                <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">
                  An email has been sent to {recipientEmail}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Signing Link (share if needed)</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={`${window.location.origin}/sign/${sentToken}`}
                  className="text-xs font-mono bg-muted"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => copyLink(sentToken)}
                  className="shrink-0"
                >
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-5 py-2">
            {/* Previous requests */}
            {docRequests.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Previous Requests
                </p>
                <div className="space-y-2">
                  {docRequests.map((req) => (
                    <div
                      key={req._id}
                      className="flex items-center justify-between gap-3 text-sm p-3 rounded-lg bg-muted/40 border"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {req.status === "signed" ? (
                          <CheckCircle2 className="w-4 h-4 text-green-700 shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{req.recipientEmail}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {req.status === "signed"
                              ? `Signed ${req.signedAt ? format(new Date(req.signedAt), "MMM d, yyyy") : ""}`
                              : `Sent ${format(new Date(req._creationTime), "MMM d, yyyy")}`}
                          </p>
                        </div>
                      </div>
                      {req.status === "pending" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="shrink-0 h-7 w-7"
                          onClick={() => copyLink(req.token)}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* New request form */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Send New Request
              </p>

              <div className="space-y-1.5">
                <Label>Recipient Name</Label>
                <Input
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="John Smith (POA)"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Recipient Email</Label>
                <Input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="john@example.com"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Your Sender Email</Label>
                <Input
                  type="email"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="admissions@yourfacility.com"
                />
                <p className="text-xs text-muted-foreground">
                  Must be a verified sender in the Emails tab.
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={handleSend} disabled={sending}>
                <Send className="w-4 h-4 mr-1.5" />
                {sending ? "Sending..." : "Send Signing Request"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
