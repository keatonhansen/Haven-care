import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import {
  DOCUMENT_TYPES,
  DOCUMENT_CATEGORIES,
  STATUS_CONFIG,
  isRequiredFor,
  requiredDocsFor,
  type DocStatus,
  type DocumentType,
} from "@/lib/document-types.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.tsx";
import {
  FileText,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Send,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import SendSignDialog from "./send-sign-dialog.tsx";
import AttachmentField from "@/components/scan/attachment-field.tsx";
import { uploadFile } from "@/lib/upload-file.ts";

type DocRecord = Doc<"documents">;

interface Props {
  leadId: Id<"leads">;
  lead: Doc<"leads">;
}

function ProgressBar({ docs, careLevel }: { docs: DocRecord[]; careLevel?: string }) {
  const required = requiredDocsFor(careLevel);
  const completed = required.filter((d) => {
    const rec = docs.find((r) => r.docType === d.key);
    return rec?.status === "signed" || rec?.status === "received";
  });
  const pct = required.length > 0 ? Math.round((completed.length / required.length) * 100) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">Move-In Checklist Progress</span>
        <span className="text-muted-foreground">
          {completed.length} / {required.length} required complete
        </span>
      </div>
      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-500",
            pct === 100 ? "bg-green-500" : "bg-primary",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">{pct}% complete</p>
    </div>
  );
}

interface DocRowProps {
  docType: DocumentType;
  record: DocRecord | undefined;
  required: boolean;
  onEdit: (docType: DocumentType, record: DocRecord | undefined) => void;
  onSendSign: (docType: DocumentType) => void;
}

function DocRow({ docType, record, required, onEdit, onSendSign }: DocRowProps) {
  const status: DocStatus = record?.status ?? "not_started";
  const cfg = STATUS_CONFIG[status];
  const fileUrl = useQuery(
    api.documents.getFileUrl,
    record?.storageId ? { storageId: record.storageId } : "skip",
  );

  return (
    <div className="flex items-center gap-3 py-2.5 px-1 group">
      {/* Status dot / check */}
      <div className="shrink-0">
        {status === "received" || status === "signed" ? (
          <CheckCircle2 className="w-4 h-4 text-green-700" />
        ) : status === "na" ? (
          <Circle className="w-4 h-4 text-muted-foreground/30" />
        ) : (
          <Circle className="w-4 h-4 text-muted-foreground/40" />
        )}
      </div>

      {/* Name */}
      <div className="flex-1 min-w-0">
        <span
          className={cn(
            "text-sm",
            (status === "received" || status === "signed") && "line-through text-muted-foreground",
            status === "na" && "text-muted-foreground",
          )}
        >
          {docType.label}
        </span>
        {required && status === "not_started" && (
          <span className="ml-1.5 text-[10px] text-destructive font-medium uppercase tracking-wide">
            {docType.required ? "Required" : "Required for memory care"}
          </span>
        )}
        {record?.notes && (
          <p className="text-xs text-muted-foreground truncate mt-0.5">{record.notes}</p>
        )}
        <div className="flex items-center gap-3 mt-0.5">
          {record?.sentAt && (
            <span className="text-[10px] text-muted-foreground">
              Sent {format(new Date(record.sentAt), "MMM d")}
            </span>
          )}
          {record?.signedAt && (
            <span className="text-[10px] text-muted-foreground">
              Signed {format(new Date(record.signedAt), "MMM d")}
            </span>
          )}
        </div>
      </div>

      {/* Status badge */}
      <span
        className={cn(
          "shrink-0 text-xs px-2 py-0.5 rounded-full font-medium",
          cfg.bg,
          cfg.color,
        )}
      >
        {cfg.label}
      </span>

      {/* File link (uploaded scan) */}
      {fileUrl && (
        <a
          href={fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-muted-foreground hover:text-foreground"
          title="View uploaded document"
          onClick={(e) => e.stopPropagation()}
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      )}

      {/* Blank template download */}
      {docType.templateUrl && !fileUrl && (
        <a
          href={docType.templateUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1"
          title="Download blank template"
          onClick={(e) => e.stopPropagation()}
        >
          <FileText className="w-3 h-3" />
          Template
        </a>
      )}

      {/* Editable Word version */}
      {docType.wordUrl && !fileUrl && (
        <a
          href={docType.wordUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1"
          title="Download editable Word version"
          onClick={(e) => e.stopPropagation()}
        >
          <FileText className="w-3 h-3" />
          Word
        </a>
      )}

      {/* Send for signature (signable docs only) */}
      {docType.signable && (
        <button
          onClick={() => onSendSign(docType)}
          className="shrink-0 text-xs text-primary hover:text-primary/80 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer px-2 py-1 rounded hover:bg-primary/10 flex items-center gap-1"
        >
          <Send className="w-3 h-3" />
          Send
        </button>
      )}

      {/* Edit button */}
      <button
        onClick={() => onEdit(docType, record)}
        className="shrink-0 text-xs text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer px-2 py-1 rounded hover:bg-accent"
      >
        Update
      </button>
    </div>
  );
}

interface EditDialogProps {
  docType: DocumentType | null;
  record: DocRecord | undefined;
  leadId: Id<"leads">;
  residentName: string;
  onClose: () => void;
}

function EditDocDialog({ docType, record, leadId, residentName, onClose }: EditDialogProps) {
  const upsert = useMutation(api.documents.upsert);
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl);
  const existingUrl = useQuery(api.documents.getFileUrl, record?.storageId ? { storageId: record.storageId } : "skip");

  const [status, setStatus] = useState<DocStatus>(record?.status ?? "not_started");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  if (!docType) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      let storageId: Id<"_storage"> | undefined = undefined;
      let fileName: string | undefined = undefined;

      if (pendingFile) {
        setUploading(true);
        storageId = await uploadFile(generateUploadUrl, pendingFile);
        fileName = pendingFile.name;
        setUploading(false);
      }

      await upsert({
        leadId,
        docType: docType.key,
        // A newly attached copy means the paperwork is in hand
        status: pendingFile && status === "not_started" ? "received" : status,
        notes: notes || undefined,
        storageId,
        fileName,
      });

      toast.success("Document updated");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error && err.message.startsWith("Upload") ? err.message : "Failed to update document");
    } finally {
      setSaving(false);
      setUploading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{docType.label}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Status</label>
            <Select value={status} onValueChange={(v) => setStatus(v as DocStatus)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.entries(STATUS_CONFIG) as [DocStatus, typeof STATUS_CONFIG[DocStatus]][]).map(
                  ([val, cfg]) => (
                    <SelectItem key={val} value={val}>
                      <span className="flex items-center gap-2">
                        <span className={cn("w-2 h-2 rounded-full inline-block", cfg.dot)} />
                        {cfg.label}
                      </span>
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Notes</label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any notes about this document..."
              rows={3}
              className="text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">Document</label>
            <AttachmentField
              file={pendingFile}
              onChange={setPendingFile}
              existingName={record?.fileName}
              existingUrl={existingUrl}
              scanLabel={`${residentName} ${docType.label}`}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || uploading}>
            {uploading ? "Uploading..." : saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DocumentChecklist({ leadId, lead }: Props) {
  const docs = useQuery(api.documents.listForLead, { leadId });
  const [editTarget, setEditTarget] = useState<{
    docType: DocumentType;
    record: DocRecord | undefined;
  } | null>(null);
  const [signTarget, setSignTarget] = useState<DocumentType | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (docs === undefined) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  const docMap = new Map(docs.map((d) => [d.docType, d]));

  const toggleCategory = (cat: string) =>
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));

  return (
    <div className="space-y-6">
      {/* Progress */}
      <div className="bg-card border rounded-xl p-4">
        <ProgressBar docs={docs} careLevel={lead.careLevel} />
      </div>

      {/* Categories */}
      {DOCUMENT_CATEGORIES.map((cat) => {
        const catDocs = DOCUMENT_TYPES.filter((d) => d.category === cat);
        if (catDocs.length === 0) return null;
        const isCollapsed = collapsed[cat];
        const completedInCat = catDocs.filter((d) => {
          const rec = docMap.get(d.key);
          return rec?.status === "signed" || rec?.status === "received";
        }).length;

        return (
          <div key={cat} className="bg-card border rounded-xl overflow-hidden">
            <button
              onClick={() => toggleCategory(cat)}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-accent/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <span className="font-semibold text-sm">{cat}</span>
                <span className="text-xs text-muted-foreground">
                  {completedInCat}/{catDocs.length}
                </span>
              </div>
              {isCollapsed ? (
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              ) : (
                <ChevronUp className="w-4 h-4 text-muted-foreground" />
              )}
            </button>

            {!isCollapsed && (
              <div className="divide-y px-4">
                {catDocs.map((dt) => (
                  <DocRow
                    key={dt.key}
                    docType={dt}
                    record={docMap.get(dt.key)}
                    required={isRequiredFor(dt, lead.careLevel)}
                    onEdit={(docType, record) => setEditTarget({ docType, record })}
                    onSendSign={(docType) => setSignTarget(docType)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Edit dialog */}
      {editTarget && (
        <EditDocDialog
          docType={editTarget.docType}
          record={editTarget.record}
          leadId={leadId}
          residentName={`${lead.firstName} ${lead.lastName}`.trim()}
          onClose={() => setEditTarget(null)}
        />
      )}

      {/* Send for signature dialog */}
      {signTarget && (
        <SendSignDialog
          docType={signTarget}
          lead={lead}
          onClose={() => setSignTarget(null)}
        />
      )}
    </div>
  );
}
