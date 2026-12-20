import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { toast } from "sonner";
import {
  Plus, Pencil, Trash2, Activity, Heart, Thermometer, Droplets, Weight,
  Zap, AlertTriangle, ChevronDown, ChevronUp,
} from "lucide-react";
import { format } from "date-fns";
import { motion, AnimatePresence } from "motion/react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { NORMAL_RANGES, isOutOfRange } from "@/convex/vitals.ts";
import WeightAndReviewsCard from "./weight-and-reviews-card.tsx";
import SignificantChangeToggle from "@/components/significant-change-toggle.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

// ─── Types ────────────────────────────────────────────────────────────────────

type VitalsDoc = Doc<"vitals">;

type VitalKey = "weight" | "systolic" | "diastolic" | "pulse" | "oxygenSat" | "glucose" | "temperature";

// ─── Config ───────────────────────────────────────────────────────────────────

const VITAL_META: Record<VitalKey, { label: string; unit: string; Icon: React.FC<{ className?: string }>; color: string; chartColor: string }> = {
  weight:      { label: "Weight",      unit: "lbs",   Icon: Weight,      color: "text-sky-700",    chartColor: "#0ea5e9" },
  systolic:    { label: "Systolic BP", unit: "mmHg",  Icon: Heart,       color: "text-rose-700",   chartColor: "#f43f5e" },
  diastolic:   { label: "Diastolic BP",unit: "mmHg",  Icon: Heart,       color: "text-pink-700",   chartColor: "#ec4899" },
  pulse:       { label: "Pulse",       unit: "bpm",   Icon: Activity,    color: "text-orange-700", chartColor: "#f97316" },
  oxygenSat:   { label: "O₂ Sat",      unit: "%",     Icon: Droplets,    color: "text-blue-600",   chartColor: "#3b82f6" },
  glucose:     { label: "Glucose",     unit: "mg/dL", Icon: Zap,         color: "text-amber-700",  chartColor: "#f59e0b" },
  temperature: { label: "Temperature", unit: "°F",    Icon: Thermometer, color: "text-teal-700",   chartColor: "#14b8a6" },
};

const VITAL_KEYS = Object.keys(VITAL_META) as VitalKey[];

// ─── Flag pill ────────────────────────────────────────────────────────────────

function FlagBadge({ vitalKey, value }: { vitalKey: VitalKey; value: number }) {
  if (!isOutOfRange(vitalKey, value)) return null;
  const r = NORMAL_RANGES[vitalKey];
  const label = value < r.min ? "Low" : "High";
  return (
    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">
      <AlertTriangle className="w-3 h-3" />
      {label}
    </span>
  );
}

// ─── Quick-stat card ──────────────────────────────────────────────────────────

function VitalCard({ vitalKey, value }: { vitalKey: VitalKey; value: number | undefined }) {
  const { label, unit, Icon, color } = VITAL_META[vitalKey];
  const flagged = value !== undefined && isOutOfRange(vitalKey, value);
  return (
    <div className={`rounded-xl border p-3 flex flex-col gap-1 ${flagged ? "border-red-300 bg-red-50" : "bg-card"}`}>
      <div className="flex items-center gap-1.5">
        <Icon className={`w-3.5 h-3.5 ${flagged ? "text-red-700" : color}`} />
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
      </div>
      {value !== undefined ? (
        <div className="flex items-end gap-1.5">
          <span className={`text-xl font-bold leading-none ${flagged ? "text-red-700" : ""}`}>{value}</span>
          <span className="text-xs text-muted-foreground mb-0.5">{unit}</span>
          {flagged && <FlagBadge vitalKey={vitalKey} value={value} />}
        </div>
      ) : (
        <span className="text-sm text-muted-foreground">—</span>
      )}
    </div>
  );
}

// ─── Sparkline chart ──────────────────────────────────────────────────────────

function VitalSparkline({ records, vitalKey }: { records: VitalsDoc[]; vitalKey: VitalKey }) {
  const { label, unit, chartColor } = VITAL_META[vitalKey];
  const data = records
    .filter((r) => r[vitalKey] !== undefined)
    .slice()
    .reverse()
    .slice(-20)
    .map((r) => ({
      date: format(new Date(r.recordedAt), "M/d"),
      value: r[vitalKey] as number,
    }));

  if (data.length < 2) return null;

  const r = NORMAL_RANGES[vitalKey];

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-xs text-muted-foreground">Normal: {r.min}–{r.max} {unit}</span>
      </div>
      <ResponsiveContainer width="100%" height={80}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} />
          <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={30} />
          <Tooltip
            contentStyle={{ fontSize: 12, borderRadius: 8 }}
            formatter={(v: unknown) => {
              const display = v !== null && v !== undefined ? String(v) : "—";
              return [`${display} ${unit}`, label];
            }}
          />
          <Line type="monotone" dataKey="value" stroke={chartColor} strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── Log / Edit form ──────────────────────────────────────────────────────────

type FormValues = {
  recordedAt: string;
  weight: string;
  systolic: string;
  diastolic: string;
  pulse: string;
  oxygenSat: string;
  glucose: string;
  temperature: string;
  position: string;
  notes: string;
};

const EMPTY_FORM: FormValues = {
  recordedAt: new Date().toISOString().slice(0, 16),
  weight: "", systolic: "", diastolic: "", pulse: "",
  oxygenSat: "", glucose: "", temperature: "",
  position: "", notes: "",
};

function toNum(s: string): number | undefined {
  const n = parseFloat(s);
  return isNaN(n) ? undefined : n;
}

function docToForm(doc: VitalsDoc): FormValues {
  return {
    recordedAt: doc.recordedAt.slice(0, 16),
    weight:      doc.weight      !== undefined ? String(doc.weight)      : "",
    systolic:    doc.systolic    !== undefined ? String(doc.systolic)    : "",
    diastolic:   doc.diastolic   !== undefined ? String(doc.diastolic)   : "",
    pulse:       doc.pulse       !== undefined ? String(doc.pulse)       : "",
    oxygenSat:   doc.oxygenSat   !== undefined ? String(doc.oxygenSat)   : "",
    glucose:     doc.glucose     !== undefined ? String(doc.glucose)     : "",
    temperature: doc.temperature !== undefined ? String(doc.temperature) : "",
    position:    doc.position ?? "",
    notes:       doc.notes ?? "",
  };
}

function VitalsDialog({
  open,
  onClose,
  editing,
  leadId,
}: {
  open: boolean;
  onClose: () => void;
  editing: VitalsDoc | null;
  leadId: Id<"leads">;
}) {
  const logVitals = useMutation(api.vitals.logVitals);
  const updateVitals = useMutation(api.vitals.updateVitals);
  const [form, setForm] = useState<FormValues>(editing ? docToForm(editing) : EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [significant, setSignificant] = useState(false);
  const [changeNote, setChangeNote] = useState("");

  const setF = (k: keyof FormValues, v: string) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async () => {
    setSaving(true);
    try {
      const payload = {
        recordedAt: new Date(form.recordedAt).toISOString(),
        weight:      toNum(form.weight),
        systolic:    toNum(form.systolic),
        diastolic:   toNum(form.diastolic),
        pulse:       toNum(form.pulse),
        oxygenSat:   toNum(form.oxygenSat),
        glucose:     toNum(form.glucose),
        temperature: toNum(form.temperature),
        position:    (form.position || undefined) as "sitting" | "standing" | "lying" | undefined,
        notes:       form.notes || undefined,
      };
      if (editing) {
        await updateVitals({ id: editing._id, ...payload });
        toast.success("Vitals updated");
      } else {
        await logVitals({
          leadId, ...payload,
          significantChange: significant || undefined,
          changeNote: significant ? changeNote.trim() || undefined : undefined,
          observedDate: significant ? form.recordedAt.slice(0, 10) : undefined,
        });
        toast.success("Vitals logged", { description: significant ? "Significant change logged. Family notice is due within 24 hours." : undefined });
      }
      onClose();
    } catch (err) {
      toast.error(errorText(err, "Failed to save vitals"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Vitals" : "Log Vitals"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>Date / Time</Label>
              <Input type="datetime-local" value={form.recordedAt} onChange={(e) => setF("recordedAt", e.target.value)} />
            </div>

            {/* BP inline */}
            <div>
              <Label>Systolic BP (mmHg)</Label>
              <Input type="number" placeholder="120" value={form.systolic} onChange={(e) => setF("systolic", e.target.value)} />
            </div>
            <div>
              <Label>Diastolic BP (mmHg)</Label>
              <Input type="number" placeholder="80" value={form.diastolic} onChange={(e) => setF("diastolic", e.target.value)} />
            </div>

            <div>
              <Label>Pulse (bpm)</Label>
              <Input type="number" placeholder="72" value={form.pulse} onChange={(e) => setF("pulse", e.target.value)} />
            </div>
            <div>
              <Label>O₂ Saturation (%)</Label>
              <Input type="number" placeholder="98" value={form.oxygenSat} onChange={(e) => setF("oxygenSat", e.target.value)} />
            </div>

            <div>
              <Label>Weight (lbs)</Label>
              <Input type="number" placeholder="150" value={form.weight} onChange={(e) => setF("weight", e.target.value)} />
            </div>
            <div>
              <Label>Temperature (°F)</Label>
              <Input type="number" step="0.1" placeholder="98.6" value={form.temperature} onChange={(e) => setF("temperature", e.target.value)} />
            </div>

            <div>
              <Label>Glucose (mg/dL)</Label>
              <Input type="number" placeholder="100" value={form.glucose} onChange={(e) => setF("glucose", e.target.value)} />
            </div>
            <div>
              <Label>Position</Label>
              <Select value={form.position} onValueChange={(v) => setF("position", v)}>
                <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="sitting">Sitting</SelectItem>
                  <SelectItem value="standing">Standing</SelectItem>
                  <SelectItem value="lying">Lying</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="col-span-2">
              <Label>Notes</Label>
              <Textarea
                placeholder="Any relevant observations…"
                value={form.notes}
                onChange={(e) => setF("notes", e.target.value)}
                rows={2}
              />
            </div>
            {!editing && (
              <div className="col-span-2">
                <SignificantChangeToggle checked={significant} onChange={setSignificant} note={changeNote} onNoteChange={setChangeNote} />
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Row expand ───────────────────────────────────────────────────────────────

function VitalsRow({ rec, onEdit, onDelete }: { rec: VitalsDoc; onEdit: () => void; onDelete: () => void }) {
  const [expanded, setExpanded] = useState(false);

  // Collect flagged vitals
  const flags = VITAL_KEYS.filter((k) => {
    const v = rec[k];
    return v !== undefined && isOutOfRange(k, v);
  });
  const hasFlags = flags.length > 0;

  return (
    <>
      <tr
        className={`border-b hover:bg-muted/30 transition-colors cursor-pointer ${hasFlags ? "bg-red-50/50" : ""}`}
        onClick={() => setExpanded((p) => !p)}
      >
        <td className="px-3 py-2.5 text-sm font-medium whitespace-nowrap">
          {format(new Date(rec.recordedAt), "MMM d, yyyy")}
          <div className="text-xs text-muted-foreground">{format(new Date(rec.recordedAt), "h:mm a")}</div>
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.systolic !== undefined && rec.diastolic !== undefined ? (
            <span className={isOutOfRange("systolic", rec.systolic) || isOutOfRange("diastolic", rec.diastolic) ? "text-red-700 font-semibold" : ""}>
              {rec.systolic}/{rec.diastolic}
            </span>
          ) : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.pulse !== undefined ? (
            <span className={isOutOfRange("pulse", rec.pulse) ? "text-red-700 font-semibold" : ""}>{rec.pulse}</span>
          ) : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.oxygenSat !== undefined ? (
            <span className={isOutOfRange("oxygenSat", rec.oxygenSat) ? "text-red-700 font-semibold" : ""}>{rec.oxygenSat}%</span>
          ) : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.weight !== undefined ? `${rec.weight} lbs` : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.temperature !== undefined ? (
            <span className={isOutOfRange("temperature", rec.temperature) ? "text-red-700 font-semibold" : ""}>{rec.temperature}°F</span>
          ) : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm">
          {rec.glucose !== undefined ? (
            <span className={isOutOfRange("glucose", rec.glucose) ? "text-red-700 font-semibold" : ""}>{rec.glucose}</span>
          ) : "—"}
        </td>
        <td className="px-3 py-2.5 text-sm text-muted-foreground text-xs">{rec.recordedByName ?? "Staff"}</td>
        <td className="px-3 py-2.5">
          <div className="flex items-center gap-1">
            {hasFlags && (
              <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-5">
                <AlertTriangle className="w-2.5 h-2.5 mr-0.5" />{flags.length}
              </Badge>
            )}
            {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </div>
        </td>
      </tr>
      <AnimatePresence>
        {expanded && (
          <tr>
            <td colSpan={9} className="p-0">
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="overflow-hidden"
              >
                <div className="px-4 py-3 bg-muted/30 border-b flex items-start justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    {rec.position && <p><span className="text-muted-foreground">Position:</span> {rec.position}</p>}
                    {rec.notes && <p><span className="text-muted-foreground">Notes:</span> {rec.notes}</p>}
                    {hasFlags && (
                      <div className="flex items-center gap-1.5 mt-1">
                        <AlertTriangle className="w-4 h-4 text-red-700" />
                        <span className="text-red-700 font-medium text-sm">
                          Out of range: {flags.map((k) => VITAL_META[k].label).join(", ")}
                        </span>
                      </div>
                    )}
                    {!rec.position && !rec.notes && !hasFlags && (
                      <span className="text-muted-foreground text-xs">No additional details</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); onEdit(); }}>
                      <Pencil className="w-3.5 h-3.5 mr-1" />Edit
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
                      <Trash2 className="w-3.5 h-3.5 mr-1" />Delete
                    </Button>
                  </div>
                </div>
              </motion.div>
            </td>
          </tr>
        )}
      </AnimatePresence>
    </>
  );
}

// ─── Main tab ─────────────────────────────────────────────────────────────────

export default function VitalsTab({ leadId }: { leadId: Id<"leads"> }) {
  const records = useQuery(api.vitals.listForLead, { leadId }) ?? [];
  const latest = useQuery(api.vitals.latestForLead, { leadId });
  const deleteVitals = useMutation(api.vitals.deleteVitals);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<VitalsDoc | null>(null);
  const [showCharts, setShowCharts] = useState(false);

  const loading = records === undefined || latest === undefined;

  const openNew = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (rec: VitalsDoc) => { setEditing(rec); setDialogOpen(true); };
  const handleDelete = async (id: Id<"vitals">) => {
    await deleteVitals({ id });
    toast.success("Record deleted");
  };

  // Alert summary: out-of-range vitals in the last reading
  const alertVitals = latest
    ? VITAL_KEYS.filter((k) => {
        const v = latest[k];
        return v !== undefined && isOutOfRange(k, v);
      })
    : [];

  return (
    <div className="space-y-4">
      <WeightAndReviewsCard leadId={leadId} />

      {/* Alert banner */}
      {alertVitals.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 dark:border-red-800 dark:bg-red-950/30"
        >
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5 dark:text-red-400" />
          <div>
            <p className="font-semibold text-sm text-red-800 dark:text-red-300">Out-of-range vitals in latest reading</p>
            <p className="text-xs text-red-700 mt-0.5 dark:text-red-400">
              {alertVitals.map((k) => {
                const v = latest![k];
                return `${VITAL_META[k].label}: ${v} ${VITAL_META[k].unit}`;
              }).join(" · ")}
            </p>
          </div>
        </motion.div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-base">Vitals</h3>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setShowCharts((p) => !p)}>
            <Activity className="w-4 h-4 mr-1" />
            {showCharts ? "Hide Charts" : "Show Charts"}
          </Button>
          <Button size="sm" onClick={openNew}>
            <Plus className="w-4 h-4 mr-1" />Log Vitals
          </Button>
        </div>
      </div>

      {/* Latest reading quick-stats */}
      {loading ? (
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
        </div>
      ) : latest && Object.keys(latest).length > 1 ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {VITAL_KEYS.map((k) => <VitalCard key={k} vitalKey={k} value={latest[k]} />)}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">
          <Activity className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p className="text-sm font-medium">No vitals recorded yet</p>
          <p className="text-xs mt-1">Click &ldquo;Log Vitals&rdquo; to record the first reading.</p>
        </div>
      )}

      {/* Trend charts */}
      <AnimatePresence>
        {showCharts && records.length >= 2 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 overflow-hidden"
          >
            {VITAL_KEYS.filter((k) => records.some((r) => r[k] !== undefined)).map((k) => (
              <VitalSparkline key={k} records={records} vitalKey={k} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* History table */}
      {records.length > 0 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 border-b text-xs font-semibold text-muted-foreground">
                <th className="px-3 py-2 text-left">Date</th>
                <th className="px-3 py-2 text-left">BP</th>
                <th className="px-3 py-2 text-left">Pulse</th>
                <th className="px-3 py-2 text-left">O₂</th>
                <th className="px-3 py-2 text-left">Weight</th>
                <th className="px-3 py-2 text-left">Temp</th>
                <th className="px-3 py-2 text-left">Glucose</th>
                <th className="px-3 py-2 text-left">By</th>
                <th className="px-3 py-2 text-left"></th>
              </tr>
            </thead>
            <tbody>
              {records.map((rec) => (
                <VitalsRow
                  key={rec._id}
                  rec={rec}
                  onEdit={() => openEdit(rec)}
                  onDelete={() => handleDelete(rec._id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dialog */}
      {dialogOpen && (
        <VitalsDialog
          open={dialogOpen}
          onClose={() => { setDialogOpen(false); setEditing(null); }}
          editing={editing}
          leadId={leadId}
        />
      )}
    </div>
  );
}
