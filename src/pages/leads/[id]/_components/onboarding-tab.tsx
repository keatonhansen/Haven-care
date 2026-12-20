import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id, Doc } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { CheckCircle2, Circle, ClipboardList, Home, Users, CalendarCheck } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { format } from "date-fns";

type Checklist = Doc<"onboarding_checklists">;

// All boolean fields used for progress computation (must match backend)
const BOOL_FIELDS: (keyof Checklist)[] = [
  "roomAssigned", "roomInspected", "internetSetup", "tvMountDone",
  "phoneMountDone", "roomKeyProvided",
  "nursingBriefed", "cnaBriefed", "diningBriefed", "activitiesBriefed",
  "housekeepingBriefed", "driverBriefed", "medTechBriefed",
  "day1Checkin", "day3Checkin", "day7Checkin",
];

function computeProgress(c: Checklist | null | undefined): number {
  if (!c) return 0;
  const done = BOOL_FIELDS.filter((f) => c[f] === true).length;
  return Math.round((done / BOOL_FIELDS.length) * 100);
}

type CheckItemProps = {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
};

function CheckItem({ label, checked, onChange, disabled }: CheckItemProps) {
  return (
    <label className={cn("flex items-center gap-3 py-2 cursor-pointer group", disabled && "opacity-60 cursor-not-allowed")}>
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onChange(!!v)}
        disabled={disabled}
        className="shrink-0"
      />
      <span className={cn("text-sm", checked && "line-through text-muted-foreground")}>{label}</span>
    </label>
  );
}

type PhaseProps = {
  title: string;
  icon: React.ElementType;
  complete: number;
  total: number;
  children: React.ReactNode;
};

function Phase({ title, icon: Icon, complete, total, children }: PhaseProps) {
  const allDone = complete === total;
  return (
    <div className={cn("rounded-lg border p-4 space-y-1", allDone && "border-green-200 bg-green-50/40 dark:border-green-800 dark:bg-green-950/20")}>
      <div className="flex items-center gap-2 mb-2">
        <div className={cn("rounded-full p-1.5", allDone ? "bg-green-100 dark:bg-green-900/40" : "bg-muted")}>
          {allDone
            ? <CheckCircle2 className="w-4 h-4 text-green-700" />
            : <Icon className="w-4 h-4 text-muted-foreground" />
          }
        </div>
        <span className="font-medium text-sm">{title}</span>
        <Badge variant={allDone ? "default" : "secondary"} className="ml-auto text-xs">
          {complete}/{total}
        </Badge>
      </div>
      <div className="divide-y">{children}</div>
    </div>
  );
}

export default function OnboardingTab({ leadId }: { leadId: Id<"leads"> }) {
  const checklist = useQuery(api.onboarding.getForLead, { leadId });
  const upsert = useMutation(api.onboarding.upsert);
  const markComplete = useMutation(api.onboarding.markComplete);
  const [saving, setSaving] = useState(false);
  const { confirm, ConfirmDialog } = useConfirm();

  // Local state for notes fields
  const [notes, setNotes] = useState<Partial<Record<string, string>>>({});

  if (checklist === undefined) {
    return <div className="py-8 text-center text-sm text-muted-foreground">Loading...</div>;
  }

  const c = checklist ?? ({} as Partial<Checklist>);
  const progress = computeProgress(checklist);
  const isFullyComplete = !!checklist?.completedAt;

  const toggle = async (field: keyof Checklist, value: boolean) => {
    setSaving(true);
    try {
      await upsert({ leadId, [field]: value } as Parameters<typeof upsert>[0]);
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const saveNotes = async (field: keyof Checklist) => {
    const val = notes[field as string];
    if (val === undefined) return;
    setSaving(true);
    try {
      await upsert({ leadId, [field]: val } as Parameters<typeof upsert>[0]);
      setNotes((n) => { const copy = { ...n }; delete copy[field as string]; return copy; });
      toast.success("Notes saved");
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleMarkComplete = async () => {
    const ok = await confirm({ title: "Mark the entire onboarding as complete?" });
    if (!ok) return;
    await markComplete({ leadId });
    toast.success("Onboarding marked complete!");
  };

  // Phase item counts
  const roomItems: (keyof Checklist)[] = ["roomAssigned", "roomInspected", "internetSetup", "tvMountDone", "phoneMountDone", "roomKeyProvided"];
  const deptItems: (keyof Checklist)[] = ["nursingBriefed", "cnaBriefed", "diningBriefed", "activitiesBriefed", "housekeepingBriefed", "driverBriefed", "medTechBriefed"];
  const followItems: (keyof Checklist)[] = ["day1Checkin", "day3Checkin", "day7Checkin"];

  const count = (fields: (keyof Checklist)[]) => fields.filter((f) => c[f] === true).length;

  return (
    <div className="space-y-5">
      {/* Header / Progress */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            <ClipboardList className="w-4 h-4 text-primary" />
            <h3 className="font-semibold">Move-In Onboarding Checklist</h3>
            {isFullyComplete && (
              <Badge className="bg-green-700 text-white text-xs gap-1">
                <CheckCircle2 className="w-3 h-3" /> Complete
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Progress value={progress} className="flex-1 h-2" />
            <span className="text-sm font-medium w-12 text-right">{progress}%</span>
          </div>
          {checklist?.completedAt && (
            <p className="text-xs text-muted-foreground mt-1">
              Completed {format(new Date(checklist.completedAt), "MMMM d, yyyy")}
            </p>
          )}
        </div>
        {!isFullyComplete && progress === 100 && (
          <Button size="sm" onClick={handleMarkComplete} disabled={saving} className="gap-1 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" /> Mark Complete
          </Button>
        )}
      </div>

      {/* Phase 1: Welcome Prep (links to Welcome Info tab) */}
      <div className="rounded-lg border p-4 bg-muted/30">
        <div className="flex items-center gap-2 mb-1">
          <div className="rounded-full bg-muted p-1.5">
            <Circle className="w-4 h-4 text-muted-foreground" />
          </div>
          <span className="font-medium text-sm">Phase 1 — Welcome Prep</span>
          <Badge variant="secondary" className="ml-auto text-xs">See Welcome Info tab</Badge>
        </div>
        <p className="text-xs text-muted-foreground pl-9">
          Chalk sign, shirt size, welcome basket, and folder — tracked in the Welcome Info tab.
        </p>
      </div>

      {/* Phase 2: Room Setup */}
      <Phase title="Phase 2 — Room Setup" icon={Home} complete={count(roomItems)} total={roomItems.length}>
        <CheckItem label="Room assigned & number recorded" checked={!!c.roomAssigned} onChange={(v) => toggle("roomAssigned", v)} disabled={saving} />
        <CheckItem label="Room inspected & ready" checked={!!c.roomInspected} onChange={(v) => toggle("roomInspected", v)} disabled={saving} />
        <CheckItem label="Internet / Wi-Fi setup" checked={!!c.internetSetup} onChange={(v) => toggle("internetSetup", v)} disabled={saving} />
        <CheckItem label="TV mount installed" checked={!!c.tvMountDone} onChange={(v) => toggle("tvMountDone", v)} disabled={saving} />
        <CheckItem label="Phone mount installed" checked={!!c.phoneMountDone} onChange={(v) => toggle("phoneMountDone", v)} disabled={saving} />
        <CheckItem label="Room key / fob provided" checked={!!c.roomKeyProvided} onChange={(v) => toggle("roomKeyProvided", v)} disabled={saving} />
        <div className="pt-2">
          <Textarea
            placeholder="Room setup notes..."
            className="text-sm min-h-[60px]"
            value={notes["roomSetupNotes"] ?? c.roomSetupNotes ?? ""}
            onChange={(e) => setNotes((n) => ({ ...n, roomSetupNotes: e.target.value }))}
            onBlur={() => saveNotes("roomSetupNotes")}
          />
        </div>
      </Phase>

      {/* Phase 3: Dept Introductions */}
      <Phase title="Phase 3 — Department Introductions" icon={Users} complete={count(deptItems)} total={deptItems.length}>
        <CheckItem label="Nursing briefed on resident" checked={!!c.nursingBriefed} onChange={(v) => toggle("nursingBriefed", v)} disabled={saving} />
        <CheckItem label="CNA briefed on resident" checked={!!c.cnaBriefed} onChange={(v) => toggle("cnaBriefed", v)} disabled={saving} />
        <CheckItem label="Dining staff briefed (dietary needs)" checked={!!c.diningBriefed} onChange={(v) => toggle("diningBriefed", v)} disabled={saving} />
        <CheckItem label="Activities staff introduced" checked={!!c.activitiesBriefed} onChange={(v) => toggle("activitiesBriefed", v)} disabled={saving} />
        <CheckItem label="Housekeeping briefed" checked={!!c.housekeepingBriefed} onChange={(v) => toggle("housekeepingBriefed", v)} disabled={saving} />
        <CheckItem label="Driver briefed on transport needs" checked={!!c.driverBriefed} onChange={(v) => toggle("driverBriefed", v)} disabled={saving} />
        <CheckItem label="Med Tech briefed on medications" checked={!!c.medTechBriefed} onChange={(v) => toggle("medTechBriefed", v)} disabled={saving} />
        <div className="pt-2">
          <Textarea
            placeholder="Department intro notes..."
            className="text-sm min-h-[60px]"
            value={notes["deptIntroNotes"] ?? c.deptIntroNotes ?? ""}
            onChange={(e) => setNotes((n) => ({ ...n, deptIntroNotes: e.target.value }))}
            onBlur={() => saveNotes("deptIntroNotes")}
          />
        </div>
      </Phase>

      {/* Phase 4: First Week Follow-ups */}
      <Phase title="Phase 4 — First Week Follow-ups" icon={CalendarCheck} complete={count(followItems)} total={followItems.length}>
        {(["day1", "day3", "day7"] as const).map((day) => {
          const checkField = `${day}Checkin` as keyof Checklist;
          const notesField = `${day}Notes` as keyof Checklist;
          const labels: Record<string, string> = { day1: "Day 1 check-in", day3: "Day 3 check-in", day7: "Day 7 check-in" };
          return (
            <div key={day}>
              <CheckItem
                label={labels[day]}
                checked={!!c[checkField]}
                onChange={(v) => toggle(checkField, v)}
                disabled={saving}
              />
              {!!c[checkField] && (
                <div className="pl-7 pb-2">
                  <Textarea
                    placeholder={`${labels[day]} notes...`}
                    className="text-sm min-h-[56px]"
                    value={notes[notesField as string] ?? (c[notesField] as string | undefined) ?? ""}
                    onChange={(e) => setNotes((n) => ({ ...n, [notesField]: e.target.value }))}
                    onBlur={() => saveNotes(notesField)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </Phase>
      {ConfirmDialog}
    </div>
  );
}
