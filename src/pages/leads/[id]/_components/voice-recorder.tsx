import { useState, useRef, useCallback } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import {
  Mic,
  MicOff,
  Square,
  Play,
  Trash2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  FileAudio,
  Loader2,
  CheckCircle2,
  Upload,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";

type Recording = Doc<"recordings">;

// Fields that can be applied to the lead profile
type ExtractedFields = {
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  phone?: string;
  email?: string;
  address?: string;
  careLevel?: string;
  diagnoses?: string;
  allergies?: string;
  medications?: string;
  mobilityNotes?: string;
  dietaryRestrictions?: string;
  hobbies?: string;
  profession?: string;
  maritalStatus?: string;
  religion?: string;
  petInfo?: string;
  veteranStatus?: string;
  poaName?: string;
  poaRelationship?: string;
  poaPhone?: string;
  poaEmail?: string;
  primaryPhysician?: string;
  preferredHospital?: string;
  insuranceInfo?: string;
  moveInDate?: string;
  generalNotes?: string;
  [key: string]: string | undefined;
};

const FIELD_LABELS: Record<string, string> = {
  firstName: "First Name",
  lastName: "Last Name",
  dateOfBirth: "Date of Birth",
  phone: "Phone",
  email: "Email",
  address: "Address",
  careLevel: "Care Level",
  diagnoses: "Diagnoses / Conditions",
  allergies: "Allergies",
  medications: "Current Medications",
  mobilityNotes: "Mobility Notes",
  dietaryRestrictions: "Dietary Restrictions",
  hobbies: "Hobbies & Interests",
  profession: "Profession",
  maritalStatus: "Marital Status",
  religion: "Religious Preference",
  petInfo: "Pet Information",
  veteranStatus: "Veteran Status",
  poaName: "POA Name",
  poaRelationship: "POA Relationship",
  poaPhone: "POA Phone",
  poaEmail: "POA Email",
  primaryPhysician: "Primary Physician",
  preferredHospital: "Preferred Hospital",
  insuranceInfo: "Insurance Information",
  moveInDate: "Move-In Date",
  generalNotes: "General Notes",
};

// Which extracted fields map to which lead fields
const LEAD_FIELD_MAP: Record<string, keyof Doc<"leads">> = {
  firstName: "firstName",
  lastName: "lastName",
  dateOfBirth: "dateOfBirth",
  phone: "phone",
  email: "email",
  address: "address",
  careLevel: "careLevel",
  moveInDate: "moveInDate",
  poaName: "poaName",
  poaRelationship: "poaRelationship",
  poaPhone: "poaPhone",
  poaEmail: "poaEmail",
};

interface Props {
  leadId: Id<"leads">;
}

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// --- Live recorder component ---
function LiveRecorder({ leadId, onSaved }: { leadId: Id<"leads">; onSaved: () => void }) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [label, setLabel] = useState("Deposit Call");
  const [saving, setSaving] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const generateUploadUrl = useMutation(api.recordings.generateUploadUrl);
  const createRecording = useMutation(api.recordings.create);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setElapsed(0);

      timerRef.current = setInterval(() => setElapsed((t) => t + 1), 1000);
    } catch {
      toast.error("Microphone permission denied. Please allow microphone access.");
    }
  };

  const stopAndSave = async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
      recorder.stream.getTracks().forEach((t) => t.stop());
    });

    if (timerRef.current) clearInterval(timerRef.current);
    setIsRecording(false);

    setSaving(true);
    try {
      const blob = new Blob(chunksRef.current, { type: "audio/webm" });
      const fileName = `${label.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.webm`;

      const uploadUrl = await generateUploadUrl();
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "audio/webm" },
        body: blob,
      });
      const { storageId } = await res.json() as { storageId: Id<"_storage"> };

      await createRecording({
        leadId,
        label,
        storageId,
        fileName,
        durationSeconds: elapsed,
      });

      toast.success("Recording saved!");
      setElapsed(0);
      onSaved();
    } catch {
      toast.error("Failed to save recording");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border rounded-xl p-4 space-y-3">
      <p className="text-sm font-semibold">Record a Conversation</p>

      <div className="flex gap-2 items-end">
        <div className="flex-1 space-y-1.5">
          <Label className="text-xs text-muted-foreground">Label</Label>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            disabled={isRecording}
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option>Deposit Call</option>
            <option>Assessment</option>
            <option>Family Meeting</option>
            <option>Tour Conversation</option>
            <option>Follow-Up Call</option>
            <option>Other</option>
          </select>
        </div>
        {isRecording && (
          <div className="flex items-center gap-2 pb-1">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-sm font-mono text-red-700">{formatDuration(elapsed)}</span>
          </div>
        )}
      </div>

      {!isRecording ? (
        <Button onClick={startRecording} className="w-full" disabled={saving}>
          <Mic className="w-4 h-4 mr-2" />
          {saving ? "Saving..." : "Start Recording"}
        </Button>
      ) : (
        <Button onClick={stopAndSave} variant="destructive" className="w-full">
          <Square className="w-4 h-4 mr-2" />
          Stop & Save
        </Button>
      )}
    </div>
  );
}

// --- Upload existing audio ---
function AudioUploader({ leadId, onSaved }: { leadId: Id<"leads">; onSaved: () => void }) {
  const [label, setLabel] = useState("Deposit Call");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const generateUploadUrl = useMutation(api.recordings.generateUploadUrl);
  const createRecording = useMutation(api.recordings.create);

  const handleUpload = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const uploadUrl = await generateUploadUrl();
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const { storageId } = await res.json() as { storageId: Id<"_storage"> };

      await createRecording({
        leadId,
        label,
        storageId,
        fileName: file.name,
      });

      toast.success("Recording uploaded!");
      setFile(null);
      onSaved();
    } catch {
      toast.error("Failed to upload recording");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border rounded-xl p-4 space-y-3">
      <p className="text-sm font-semibold">Upload a Recording</p>
      <div className="flex gap-2 items-end">
        <div className="flex-1 space-y-1.5">
          <Label className="text-xs text-muted-foreground">Label</Label>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option>Deposit Call</option>
            <option>Assessment</option>
            <option>Family Meeting</option>
            <option>Tour Conversation</option>
            <option>Follow-Up Call</option>
            <option>Other</option>
          </select>
        </div>
      </div>
      <div
        className="border-2 border-dashed rounded-lg p-3 text-center cursor-pointer hover:bg-accent/30 transition-colors"
        onClick={() => fileRef.current?.click()}
      >
        {file ? (
          <p className="text-sm font-medium text-primary">{file.name}</p>
        ) : (
          <p className="text-sm text-muted-foreground"><Upload className="w-4 h-4 inline mr-1" />Click to select an audio file</p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      {file && (
        <Button onClick={handleUpload} disabled={saving} className="w-full">
          {saving ? "Uploading..." : "Save Recording"}
        </Button>
      )}
    </div>
  );
}

// --- Extracted fields review dialog ---
interface ReviewDialogProps {
  recording: Recording;
  fields: ExtractedFields;
  transcript: string;
  leadId: Id<"leads">;
  onClose: () => void;
}

function ReviewDialog({ recording, fields, transcript, leadId, onClose }: ReviewDialogProps) {
  const updateLead = useMutation(api.leads.update);
  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const s: Record<string, boolean> = {};
    Object.keys(fields).forEach((k) => { if (fields[k]) s[k] = true; });
    return s;
  });
  const [editedFields, setEditedFields] = useState<ExtractedFields>({ ...fields });
  const [applying, setApplying] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const applyable = Object.keys(LEAD_FIELD_MAP).filter((k) => editedFields[k]);
  const notesFields = Object.keys(editedFields).filter((k) => !LEAD_FIELD_MAP[k] && editedFields[k]);

  const handleApply = async () => {
    setApplying(true);
    try {
      // Only apply safe string fields that directly map to lead profile fields
      const safeStringKeys = [
        "firstName", "lastName", "dateOfBirth", "phone", "email",
        "address", "careLevel", "moveInDate",
        "poaName", "poaRelationship", "poaPhone", "poaEmail",
      ] as const;
      type SafeKey = typeof safeStringKeys[number];

      const update: Partial<Record<SafeKey, string>> = {};
      safeStringKeys.forEach((k) => {
        if (selected[k] && editedFields[k]) {
          update[k] = editedFields[k];
        }
      });

      // Append non-profile fields to notes
      const extraNotes = notesFields
        .filter((k) => selected[k] && editedFields[k])
        .map((k) => `${FIELD_LABELS[k] ?? k}: ${editedFields[k]}`)
        .join("\n");

      const notesUpdate = extraNotes ? { notes: extraNotes } : {};

      if (Object.keys(update).length > 0 || extraNotes) {
        await updateLead({ id: leadId, ...update, ...notesUpdate });
        toast.success("Profile updated from recording!");
      }
      onClose();
    } catch {
      toast.error("Failed to apply fields");
    } finally {
      setApplying(false);
    }
  };

  const allSelected = [...applyable, ...notesFields].every((k) => selected[k]);
  const toggleAll = () => {
    const next = !allSelected;
    const s: Record<string, boolean> = {};
    [...applyable, ...notesFields].forEach((k) => { s[k] = next; });
    setSelected(s);
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            AI Extracted Fields — {recording.label}
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Review and select which fields to apply to the resident profile.
          </p>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Transcript toggle */}
          <button
            onClick={() => setShowTranscript((v) => !v)}
            className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full text-left cursor-pointer"
          >
            {showTranscript ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {showTranscript ? "Hide" : "Show"} transcript
          </button>
          {showTranscript && (
            <div className="bg-muted/50 rounded-lg p-3 max-h-40 overflow-y-auto">
              <p className="text-xs whitespace-pre-wrap">{transcript}</p>
            </div>
          )}

          {/* Select all */}
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">{plural(Object.values(selected).filter(Boolean).length, "field")} selected</p>
            <button onClick={toggleAll} className="text-xs text-primary hover:underline cursor-pointer">
              {allSelected ? "Deselect all" : "Select all"}
            </button>
          </div>

          {/* Profile fields */}
          {applyable.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Profile Fields</p>
              <div className="space-y-2">
                {applyable.map((k) => (
                  <div key={k} className={cn("flex items-start gap-3 p-2.5 rounded-lg border transition-colors", selected[k] ? "bg-primary/5 border-primary/20" : "border-border")}>
                    <input
                      type="checkbox"
                      checked={selected[k] ?? false}
                      onChange={(e) => setSelected((s) => ({ ...s, [k]: e.target.checked }))}
                      className="mt-0.5 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-muted-foreground font-medium">{FIELD_LABELS[k]}</p>
                      <input
                        type="text"
                        value={editedFields[k] ?? ""}
                        onChange={(e) => setEditedFields((f) => ({ ...f, [k]: e.target.value }))}
                        className="mt-0.5 text-sm w-full bg-transparent border-none outline-none font-medium"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Extra notes fields */}
          {notesFields.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Additional Info (saved to Notes)</p>
              <div className="space-y-2">
                {notesFields.map((k) => (
                  <div key={k} className={cn("flex items-start gap-3 p-2.5 rounded-lg border transition-colors", selected[k] ? "bg-primary/5 border-primary/20" : "border-border")}>
                    <input
                      type="checkbox"
                      checked={selected[k] ?? false}
                      onChange={(e) => setSelected((s) => ({ ...s, [k]: e.target.checked }))}
                      className="mt-0.5 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-muted-foreground font-medium">{FIELD_LABELS[k] ?? k}</p>
                      <p className="text-sm mt-0.5">{editedFields[k]}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {applyable.length === 0 && notesFields.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">No structured fields were extracted from this recording. Try a longer conversation with more resident details.</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleApply} disabled={applying || Object.values(selected).every((v) => !v)}>
            <CheckCircle2 className="w-4 h-4 mr-1.5" />
            {applying ? "Applying..." : "Apply to Profile"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Single recording row ---
function RecordingRow({ recording }: { recording: Recording }) {
  const transcribeAndExtract = useAction(api.ai.transcribeAndExtract);
  const removeRecording = useMutation(api.recordings.remove);
  const [processing, setProcessing] = useState(false);
  const [reviewData, setReviewData] = useState<{ fields: ExtractedFields; transcript: string } | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  // Parse already-extracted fields if available
  const cachedFields: ExtractedFields | null = recording.extractedFields
    ? JSON.parse(recording.extractedFields) as ExtractedFields
    : null;

  const handleExtract = async () => {
    setProcessing(true);
    try {
      const result = await transcribeAndExtract({ recordingId: recording._id });
      setReviewData({ fields: result.fields as ExtractedFields, transcript: result.transcript });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Transcription failed";
      toast.error(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleReviewCached = () => {
    if (cachedFields && recording.transcript) {
      setReviewData({ fields: cachedFields, transcript: recording.transcript });
    }
  };

  const handleDelete = async () => {
    try {
      await removeRecording({ id: recording._id });
      toast.success("Recording deleted");
    } catch {
      toast.error("Failed to delete recording");
    }
  };

  return (
    <div className="bg-card border rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <FileAudio className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-sm">{recording.label}</p>
            <p className="text-xs text-muted-foreground">
              {format(new Date(recording._creationTime), "MMM d, yyyy h:mm a")}
              {recording.durationSeconds ? ` · ${formatDuration(recording.durationSeconds)}` : ""}
            </p>
          </div>
        </div>
        <button
          onClick={handleDelete}
          className="shrink-0 text-muted-foreground hover:text-destructive transition-colors cursor-pointer p-1"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Status / actions */}
      <div className="flex gap-2 flex-wrap">
        {recording.transcript ? (
          <>
            <span className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Transcribed
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={handleReviewCached}
            >
              <Sparkles className="w-3.5 h-3.5 mr-1" />
              Review Extracted Fields
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={handleExtract}
            disabled={processing}
            className="h-8 text-xs"
          >
            {processing ? (
              <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Transcribing & Extracting...</>
            ) : (
              <><Sparkles className="w-3.5 h-3.5 mr-1.5" />Transcribe & Extract Info</>
            )}
          </Button>
        )}
      </div>

      {/* Review dialog */}
      {reviewData && (
        <ReviewDialog
          recording={recording}
          fields={reviewData.fields}
          transcript={reviewData.transcript}
          leadId={recording.leadId}
          onClose={() => setReviewData(null)}
        />
      )}
    </div>
  );
}

// --- Main exported component ---
export default function VoiceRecorder({ leadId }: Props) {
  const recordings = useQuery(api.recordings.listForLead, { leadId });
  const [tab, setTab] = useState<"record" | "upload">("record");

  return (
    <div className="space-y-5">
      {/* Tab toggle */}
      <div className="flex gap-1 bg-muted/50 rounded-lg p-1 w-fit">
        {(["record", "upload"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "px-3 py-1.5 rounded text-sm font-medium transition-colors cursor-pointer capitalize",
              tab === t ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t === "record" ? "🎙 Record" : "📁 Upload"}
          </button>
        ))}
      </div>

      {tab === "record" ? (
        <LiveRecorder leadId={leadId} onSaved={() => {}} />
      ) : (
        <AudioUploader leadId={leadId} onSaved={() => {}} />
      )}

      {/* Saved recordings */}
      <div className="space-y-2">
        <p className="text-sm font-semibold">Saved Recordings</p>
        {recordings === undefined && (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
          </div>
        )}
        {recordings?.length === 0 && (
          <p className="text-sm text-muted-foreground">No recordings yet. Record or upload a conversation above.</p>
        )}
        {recordings?.map((r) => <RecordingRow key={r._id} recording={r} />)}
      </div>
    </div>
  );
}
