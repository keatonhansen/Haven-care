import { useMemo, useState } from "react";
import { Brain, Check, Shirt, Trash2, X } from "lucide-react";
import type { PlannerApartment, PlannerData } from "@/convex/housekeepingSections.ts";
import { BALANCE_TOLERANCE, compareRooms, MAX_ZONE_NAME, MAX_ZONES, sectionLoads } from "@/convex/housekeepingSectionsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";
import { hasLaundry, isMemoryCare, labelOf, SECTION_COLORS, type Draft } from "../_lib/sections.ts";

type Staff = PlannerData["staff"][number];
type Props = {
  draft: Draft;
  apartments: PlannerApartment[];
  staff: Staff[];
  canEdit: boolean;
  update: (fn: (d: Draft) => Draft) => void;
};

const NO_STAFF = "none";
const aptKey = (n: string) => `a:${n}`;
const zoneKey = (n: string) => `z:${n}`;

/** Move apartments and zones (by selection key) into one section. */
function moveKeys(d: Draft, keys: Set<string>, section: number): Draft {
  const rooms = { ...d.rooms };
  for (const k of keys) if (k.startsWith("a:")) rooms[k.slice(2)] = section;
  return { ...d, rooms, zones: d.zones.map((z) => (keys.has(zoneKey(z.name)) ? { ...z, section } : z)) };
}

function Chip({ label, selected, tone, laundry, onToggle, onDragStart, disabled, title }: {
  label: string; selected: boolean; tone: "mc" | "al" | "vacant" | "zone"; laundry?: boolean;
  onToggle: () => void; onDragStart: (e: React.DragEvent) => void; disabled: boolean; title?: string;
}) {
  return (
    <button
      type="button"
      draggable={!disabled}
      onDragStart={onDragStart}
      onClick={onToggle}
      disabled={disabled}
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium tabular-nums transition-colors",
        !disabled && "cursor-pointer hover:border-primary",
        tone === "mc" && "bg-violet-500/10 border-violet-500/30",
        tone === "al" && "bg-background",
        tone === "vacant" && "bg-muted text-muted-foreground border-dashed",
        tone === "zone" && "bg-secondary",
        selected && "bg-yellow-300 border-yellow-500 text-yellow-950 dark:bg-yellow-400 dark:text-yellow-950",
      )}
    >
      {tone === "mc" && <Brain className="w-3 h-3" />}
      {label}
      {laundry && <Shirt className="w-3 h-3" />}
    </button>
  );
}

export default function SectionBoard({ draft, apartments, staff, canEdit, update }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [zoneName, setZoneName] = useState("");
  const [range, setRange] = useState({ from: "", to: "", section: "0" });

  const byNumber = useMemo(() => new Map(apartments.map((a) => [a.roomNumber, a])), [apartments]);
  const n = draft.sections.length;
  const { loads, diffs } = sectionLoads(
    Object.entries(draft.rooms).map(([roomNumber, section]) => ({ roomNumber, section })),
    (r) => byNumber.get(r)?.weight ?? 0,
    n,
  );
  const unassigned = apartments.filter((a) => draft.rooms[a.roomNumber] === undefined);

  const toggle = (key: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const moveSelected = (section: number) => {
    update((d) => moveKeys(d, selected, section));
    setSelected(new Set());
  };

  const startDrag = (key: string) => (e: React.DragEvent) => {
    // Dragging a selected chip carries the whole selection with it
    const keys = selected.has(key) ? [...selected] : [key];
    e.dataTransfer.setData("text/plain", JSON.stringify(keys));
    e.dataTransfer.effectAllowed = "move";
  };

  const drop = (section: number) => (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    try {
      const keys = JSON.parse(e.dataTransfer.getData("text/plain")) as unknown;
      if (!Array.isArray(keys)) return;
      update((d) => moveKeys(d, new Set(keys.filter((k): k is string => typeof k === "string")), section));
      setSelected(new Set());
    } catch {
      // Ignore drops from outside the planner
    }
  };

  const addZone = () => {
    const name = zoneName.trim().slice(0, MAX_ZONE_NAME);
    if (!name || draft.zones.some((z) => z.name.toLowerCase() === name.toLowerCase())) return;
    update((d) => ({ ...d, zones: [...d.zones, { name, section: 0 }] }));
    setZoneName("");
  };

  const deleteZones = () => {
    update((d) => ({ ...d, zones: d.zones.filter((z) => !selected.has(zoneKey(z.name))) }));
    setSelected(new Set());
  };

  const moveRange = () => {
    const lo = range.from.trim();
    const hi = range.to.trim() || lo;
    if (!lo) return;
    const [a, b] = compareRooms(lo, hi) <= 0 ? [lo, hi] : [hi, lo];
    const keys = new Set(apartments.filter((x) => compareRooms(x.roomNumber, a) >= 0 && compareRooms(x.roomNumber, b) <= 0).map((x) => aptKey(x.roomNumber)));
    if (keys.size) update((d) => moveKeys(d, keys, Number(range.section)));
  };

  const selectedZones = [...selected].filter((k) => k.startsWith("z:")).length;

  const aptChip = (a: PlannerApartment) => (
    <Chip
      key={a.roomNumber}
      label={a.roomNumber}
      tone={a.residents.length === 0 ? "vacant" : isMemoryCare(a) ? "mc" : "al"}
      laundry={hasLaundry(a)}
      selected={selected.has(aptKey(a.roomNumber))}
      onToggle={() => toggle(aptKey(a.roomNumber))}
      onDragStart={startDrag(aptKey(a.roomNumber))}
      disabled={!canEdit}
      title={a.residents.length ? `${a.residents.map((r) => r.name).join(" & ")}, ${a.weight} cleanings a week` : "Vacant, no cleanings scheduled"}
    />
  );

  return (
    <div className="space-y-4">
      {canEdit && selected.size > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 shadow-sm">
          <span className="text-sm font-medium px-1">{selected.size} selected, move to:</span>
          {draft.sections.map((_, i) => (
            <Button key={i} size="sm" variant="secondary" className="cursor-pointer gap-1.5" onClick={() => moveSelected(i)}>
              <span className={cn("w-2.5 h-2.5 rounded-full", SECTION_COLORS[i].bar)} />{labelOf(draft, i)}
            </Button>
          ))}
          {selectedZones > 0 && (
            <Button size="sm" variant="ghost" className="cursor-pointer text-destructive" onClick={deleteZones}>
              <Trash2 className="w-3.5 h-3.5" />Delete {selectedZones} zone{selectedZones > 1 ? "s" : ""}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="cursor-pointer" onClick={() => setSelected(new Set())}><X className="w-3.5 h-3.5" />Clear</Button>
        </div>
      )}

      {canEdit && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">Move apartments</span>
            <Input className="w-20 h-9" placeholder="101" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="From apartment" />
            <span>to</span>
            <Input className="w-20 h-9" placeholder="112" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="To apartment" />
            <Select value={range.section} onValueChange={(v) => setRange({ ...range, section: v })}>
              <SelectTrigger className="w-36 h-9 cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>{draft.sections.map((_, i) => <SelectItem key={i} value={String(i)}>{labelOf(draft, i)}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="sm" className="cursor-pointer" onClick={moveRange}>Move</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">Add zone</span>
            <Input className="flex-1 min-w-32 h-9" placeholder="Courtyard" value={zoneName} maxLength={MAX_ZONE_NAME} onChange={(e) => setZoneName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addZone()} />
            <Button size="sm" className="cursor-pointer" onClick={addZone} disabled={draft.zones.length >= MAX_ZONES}>Add</Button>
          </div>
        </div>
      )}

      <div className={cn("grid gap-3", n <= 2 ? "md:grid-cols-2" : n === 4 ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-2 xl:grid-cols-3")}>
        {draft.sections.map((s, i) => {
          const mine = apartments.filter((a) => draft.rooms[a.roomNumber] === i);
          const mc = mine.filter(isMemoryCare);
          const others = mine.filter((a) => !isMemoryCare(a));
          const zones = draft.zones.filter((z) => z.section === i);
          const balanced = Math.abs(diffs[i]) <= BALANCE_TOLERANCE;
          const color = SECTION_COLORS[i];
          const selectAll = (keys: string[]) => setSelected((cur) => new Set([...cur, ...keys]));
          return (
            <Card
              key={i}
              onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragOver(i); } }}
              onDragLeave={() => setDragOver(null)}
              onDrop={drop(i)}
              className={cn("py-0 gap-0 overflow-hidden transition-shadow", dragOver === i && "ring-2 ring-primary")}
            >
              <div className={cn("h-1", color.bar)} />
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={cn("font-semibold", color.text)}>Section {String.fromCharCode(65 + i)}</h3>
                  <Badge variant="secondary" className={cn("tabular-nums", balanced ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300")}>
                    {balanced && <Check className="w-3 h-3" />}{diffs[i] > 0 ? "+" : ""}{diffs[i]}
                  </Badge>
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <Input
                    value={s.name}
                    placeholder="Housekeeper name"
                    disabled={!canEdit}
                    maxLength={60}
                    className="h-9"
                    onChange={(e) => update((d) => ({ ...d, sections: d.sections.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))}
                  />
                  {staff.length > 0 && (
                    <Select
                      value={s.staffId ?? NO_STAFF}
                      disabled={!canEdit}
                      onValueChange={(v) => {
                        const person = staff.find((p) => p._id === v);
                        update((d) => ({
                          ...d,
                          sections: d.sections.map((x, j) => (j === i ? (person ? { name: person.name, staffId: person._id } : { name: x.name }) : x)),
                        }));
                      }}
                    >
                      <SelectTrigger className="h-9 w-28 cursor-pointer" aria-label="Link a staff account"><SelectValue placeholder="Staff" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_STAFF}>Not linked</SelectItem>
                        {staff.map((p) => <SelectItem key={p._id} value={p._id}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  <b className="text-foreground">{mine.length}</b> apartments ({mc.length} memory care) · <b className="text-foreground">{loads[i]}</b> cleanings a week · {mine.filter(hasLaundry).length} on laundry
                </p>

                <Group title="Common areas" onSelectAll={canEdit && zones.length ? () => selectAll(zones.map((z) => zoneKey(z.name))) : undefined}>
                  {zones.map((z) => (
                    <Chip key={z.name} label={z.name} tone="zone" selected={selected.has(zoneKey(z.name))} onToggle={() => toggle(zoneKey(z.name))} onDragStart={startDrag(zoneKey(z.name))} disabled={!canEdit} />
                  ))}
                </Group>
                {mc.length > 0 && (
                  <Group title="Memory care" onSelectAll={canEdit ? () => selectAll(mc.map((a) => aptKey(a.roomNumber))) : undefined}>{mc.map(aptChip)}</Group>
                )}
                <Group title={mc.length ? "Other apartments" : "Apartments"} onSelectAll={canEdit && others.length ? () => selectAll(others.map((a) => aptKey(a.roomNumber))) : undefined}>
                  {others.map(aptChip)}
                </Group>

                {canEdit && selected.size > 0 && (
                  <Button size="sm" variant="secondary" className="w-full cursor-pointer" onClick={() => moveSelected(i)}>Move selected here ({selected.size})</Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {unassigned.length > 0 && (
        <Card className="py-4 border-dashed">
          <CardContent className="px-4 space-y-2">
            <p className="text-sm font-medium">Not in a section yet ({unassigned.length})</p>
            <p className="text-xs text-muted-foreground">New apartments land here. Select them and pick a section, or drag them onto one.</p>
            <div className="flex flex-wrap gap-1.5">{unassigned.map(aptChip)}</div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><Brain className="w-3 h-3" />Memory care</span>
        <span className="inline-flex items-center gap-1"><Shirt className="w-3 h-3" />Personal laundry (set in each resident's cleaning plan)</span>
        <span>Dashed: vacant</span>
        <span>The number on each section is its distance from an even split of weekly cleanings. Green means balanced.</span>
      </div>
    </div>
  );
}

function Group({ title, onSelectAll, children }: { title: string; onSelectAll?: () => void; children: React.ReactNode }) {
  const empty = Array.isArray(children) && children.length === 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
        {onSelectAll && <button type="button" onClick={onSelectAll} className="text-xs text-primary hover:underline cursor-pointer">Select all</button>}
      </div>
      <div className="flex flex-wrap gap-1.5">{empty ? <span className="text-xs text-muted-foreground">None</span> : children}</div>
    </div>
  );
}
