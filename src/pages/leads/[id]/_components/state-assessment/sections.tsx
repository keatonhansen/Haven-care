import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { CheckCircle2, Circle } from "lucide-react";
import {
  ADL_ITEMS, ADL_LEVELS, CONTINENCE, MED_LEVELS, NURSING_TASKS, RESPONSIBLE, SIDE_RAILS, STATE_AREAS,
  TYPE_I_MAX_DEPENDENT_ADLS, dependentAdlCount, exceedsTypeIDependency,
  type AssessmentDraft, type MedLevel,
} from "@/convex/stateAssessmentLogic.ts";
import { cn } from "@/lib/utils.ts";
import Choice from "./choice.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";

type Props = { draft: AssessmentDraft; onChange: (d: AssessmentDraft) => void; disabled: boolean };

const AREA = Object.fromEntries(STATE_AREAS.map((a) => [a.key, a]));

function Section({ areas, title, draft, children }: { areas: string[]; title: string; draft: AssessmentDraft; children: React.ReactNode }) {
  const done = areas.every((k) => AREA[k].complete(draft));
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {done ? <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" /> : <Circle className="w-4 h-4 text-muted-foreground" />}
        {title}
        <span className="text-xs font-normal text-muted-foreground">{areas.map((k) => `(${AREA[k].letter})`).join(" ")}</span>
      </h3>
      {children}
    </section>
  );
}

function Narrative({ id, label, placeholder, draft, onChange, disabled }: Props & { id: string; label: string; placeholder: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`n-${id}`}>{label}</Label>
      <Textarea
        id={`n-${id}`}
        rows={2}
        value={draft.narratives[id] ?? ""}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange({ ...draft, narratives: { ...draft.narratives, [id]: e.target.value } })}
      />
    </div>
  );
}

function LevelRow({ id, label, ...p }: Props & { id: string; label: string }) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm">{label}</span>
      <Choice label={label} options={ADL_LEVELS} value={p.draft.levels[id]} disabled={p.disabled}
        onChange={(v) => p.onChange({ ...p.draft, levels: { ...p.draft.levels, [id]: v } })} />
    </div>
  );
}

function CheckRow({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean | undefined; onChange: (v: boolean) => void; disabled: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={!!checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="font-normal cursor-pointer">{label}</Label>
    </div>
  );
}

export default function AssessmentSections(props: Props) {
  const { draft, onChange, disabled } = props;
  const set = (patch: Partial<AssessmentDraft>) => onChange({ ...draft, ...patch });
  const usesRail = !!draft.sideRail && draft.sideRail !== "none";

  return (
    <div className="space-y-4">
      <Section areas={["medication"]} title="Medication assistance" draft={draft}>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(MED_LEVELS) as MedLevel[]).map((k) => (
            <button key={k} type="button" disabled={disabled} onClick={() => set({ medicationLevel: k })}
              aria-pressed={draft.medicationLevel === k}
              className={cn("rounded-lg border p-3 text-left transition-colors cursor-pointer disabled:cursor-default",
                draft.medicationLevel === k ? "border-primary bg-accent" : "hover:bg-muted")}>
              <p className="text-sm font-medium">{MED_LEVELS[k].label}</p>
              <p className="text-xs text-muted-foreground">{MED_LEVELS[k].detail}</p>
            </button>
          ))}
        </div>
        {draft.medicationLevel === "family" && (
          <CheckRow id="waiver" label="Signed family medication waiver is on file" checked={draft.familyWaiverOnFile} disabled={disabled} onChange={(v) => set({ familyWaiverOnFile: v })} />
        )}
        <Narrative {...props} id="medication" label="Comments" placeholder="Allergies, reminders needed, who fills prescriptions..." />
      </Section>

      <Section areas={["communication", "memory"]} title="Communication, memory and decisions" draft={draft}>
        <LevelRow {...props} id="communication" label="Ability to communicate" />
        <LevelRow {...props} id="decisions" label="Daily decision-making" />
        <Narrative {...props} id="memory" label="Memory" placeholder="Oriented to person, place, time; answers memory questions..." />
      </Section>

      <Section areas={["adls"]} title="Physical functioning and ADLs" draft={draft}>
        <div className="space-y-2.5">{ADL_ITEMS.map((i) => <LevelRow key={i.key} {...props} id={i.key} label={i.label} />)}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge tone={exceedsTypeIDependency(draft) ? "critical" : dependentAdlCount(draft.levels) > 0 ? "warning" : "info"}>
            {dependentAdlCount(draft.levels)} of {ADL_ITEMS.length} ADLs dependent
          </StatusBadge>
          {exceedsTypeIDependency(draft)
            ? <span>Type I allows {TYPE_I_MAX_DEPENDENT_ADLS} at most. This resident may need Type II.</span>
            : <span>Type I residents may be dependent in up to {TYPE_I_MAX_DEPENDENT_ADLS} ADLs.</span>}
        </div>
        <Narrative {...props} id="adls" label="Specific assistance needed" placeholder="e.g. Standby assist with shower twice weekly" />
      </Section>

      <Section areas={["continence"]} title="Continence" draft={draft}>
        <Choice label="Continence" options={CONTINENCE} value={draft.continence} disabled={disabled} onChange={(v) => set({ continence: v })} />
        <Narrative {...props} id="continence" label="Describe" placeholder="Briefs, toileting schedule..." />
      </Section>

      <Section areas={["mood", "diagnoses"]} title="Mood, behavior and diagnoses" draft={draft}>
        <Narrative {...props} id="mood" label="Mood and behavior patterns" placeholder="Pleasant, sundowning, exit-seeking..." />
        <Narrative {...props} id="diagnoses" label="Diagnoses related to ADLs, behavior, treatments or risk of death" placeholder="Dementia, CHF, diabetes type 2..." />
      </Section>

      <Section areas={["assistive_devices", "prosthetics"]} title="Devices and prosthetics" draft={draft}>
        <Narrative {...props} id="assistive_devices" label="Assistive devices" placeholder="Walker, wheelchair, cane — or none" />
        <Narrative {...props} id="prosthetics" label="Prosthetics" placeholder="Glasses, dentures, hearing aids — or none" />
      </Section>

      <Section areas={["special_treatments"]} title="Special treatments and procedures" draft={draft}>
        <p className="text-xs text-muted-foreground">Who is responsible for each task (AL Nursing Guidelines).</p>
        <div className="space-y-2.5">
          {NURSING_TASKS.map((t) => (
            <div key={t.key} className="space-y-1.5">
              <span className="text-sm">{t.label}</span>
              <Choice label={t.label} options={RESPONSIBLE} value={draft.nursingTasks[t.key]} disabled={disabled}
                onChange={(v) => set({ nursingTasks: { ...draft.nursingTasks, [t.key]: v } })} />
            </div>
          ))}
        </div>
        <div className="space-y-2 rounded-lg bg-muted/50 p-3">
          <span className="text-sm font-medium">Half side rail or bed cane</span>
          <Choice label="Side rail" options={SIDE_RAILS} value={draft.sideRail} disabled={disabled}
            onChange={(v) => set({ sideRail: v, ...(v === "none" ? { sideRailCognitiveOk: undefined, sideRailEntrapmentChecked: undefined } : {}) })} />
          {usesRail && (
            <div className="space-y-2 pt-1">
              <CheckRow id="rail-cog" label="Resident is cognitively able to use it (positioning and bed mobility only)" checked={draft.sideRailCognitiveOk} disabled={disabled} onChange={(v) => set({ sideRailCognitiveOk: v })} />
              <CheckRow id="rail-ent" label="Bed entrapment risk assessed; not used as a restraint" checked={draft.sideRailEntrapmentChecked} disabled={disabled} onChange={(v) => set({ sideRailEntrapmentChecked: v })} />
            </div>
          )}
        </div>
        <Narrative {...props} id="special_treatments" label="Other treatments" placeholder="Oxygen, CPAP, therapy, home health orders..." />
      </Section>

      <Section areas={["weight"]} title="Weight" draft={draft}>
        <div className="space-y-1.5 max-w-40">
          <Label htmlFor="weight">Current weight (lb)</Label>
          <Input id="weight" type="number" min={1} max={1000} disabled={disabled} value={draft.weightLbs ?? ""}
            onChange={(e) => set({ weightLbs: e.target.value ? Number(e.target.value) : undefined })} placeholder="150" />
        </div>
        <Narrative {...props} id="weight" label="Weight loss or gain" placeholder="Stable, or lost 8 lb since last assessment..." />
      </Section>

      <Section areas={["leisure"]} title="Leisure and interests" draft={draft}>
        <Narrative {...props} id="leisure" label="Current and past interests" placeholder="Gardening, hymn sing, card games..." />
      </Section>
    </div>
  );
}
