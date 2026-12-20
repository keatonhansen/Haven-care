import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { Authenticated } from "convex/react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from "@/components/ui/empty.tsx";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  ConciergeBell,
  Shirt,
  Gift,
  FolderOpen,
  PenLine,
  Users,
  CalendarDays,
} from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { cn } from "@/lib/utils.ts";
import WaitingPackagesPanel from "./_components/waiting-packages-panel.tsx";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type WelcomePrep = Doc<"welcome_prep">;
type Lead = Doc<"leads">;

interface MoveInEntry {
  resident: Lead;
  prep: WelcomePrep | null;
}

// ---------------------------------------------------------------------------
// Chalk Name Card
// ---------------------------------------------------------------------------
function ChalkNameCard({ resident, prep }: { resident: Lead; prep: WelcomePrep | null }) {
  const chalkName = resident.chalkName || resident.firstName;
  const confirmed = prep?.chalkNameConfirmed ?? false;
  const upsert = useMutation(api.welcomePrep.upsert);

  const toggle = async () => {
    try {
      await upsert({ leadId: resident._id, chalkNameConfirmed: !confirmed });
    } catch {
      toast.error("Failed to update");
    }
  };

  return (
    <div
      className={cn(
        "rounded-2xl border-2 p-5 text-center space-y-3 transition-colors",
        confirmed ? "border-green-400 bg-green-50 dark:bg-green-950/20" : "border-amber-300 bg-amber-50 dark:bg-amber-950/20",
      )}
    >
      <div className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        <PenLine className="w-3.5 h-3.5" />
        Chalk Sign — Spell it exactly like this:
      </div>
      {/* Big chalk-style name display */}
      <p
        className="text-4xl font-bold leading-tight"
        style={{ fontFamily: "'Georgia', serif", letterSpacing: "0.04em" }}
      >
        {chalkName}
      </p>
      {resident.preferredName && resident.preferredName !== resident.firstName && (
        <p className="text-sm text-muted-foreground">Goes by: <strong>{resident.preferredName}</strong></p>
      )}
      <button
        onClick={toggle}
        className={cn(
          "flex items-center gap-2 mx-auto text-sm font-medium px-4 py-1.5 rounded-full border transition-colors cursor-pointer",
          confirmed
            ? "bg-green-100 text-green-800 border-green-300 dark:bg-green-900/30 dark:text-green-400"
            : "bg-background hover:bg-accent border-border text-muted-foreground",
        )}
      >
        {confirmed ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
        {confirmed ? "Sign confirmed ✓" : "Mark sign as done"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Checklist Item
// ---------------------------------------------------------------------------
function CheckItem({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="flex items-center gap-3 cursor-pointer group py-1.5">
      <Checkbox checked={checked} onCheckedChange={onToggle} className="cursor-pointer" />
      <span className={cn("text-sm transition-colors", checked && "line-through text-muted-foreground")}>
        {label}
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Prep Checklist Card
// ---------------------------------------------------------------------------
function PrepCard({ resident, prep }: { resident: Lead; prep: WelcomePrep | null }) {
  const upsert = useMutation(api.welcomePrep.upsert);
  const [customItemText, setCustomItemText] = useState(prep?.basketCustomItem ?? "");
  const [editingCustom, setEditingCustom] = useState(false);

  const toggle = async (field: keyof Omit<WelcomePrep, "_id" | "_creationTime" | "leadId" | "updatedBy" | "notes" | "basketCustomItem">) => {
    try {
      await upsert({ leadId: resident._id, [field]: !(prep?.[field] ?? false) });
    } catch {
      toast.error("Failed to update");
    }
  };

  const saveCustomItem = async () => {
    try {
      await upsert({ leadId: resident._id, basketCustomItem: customItemText });
      setEditingCustom(false);
    } catch {
      toast.error("Failed to save");
    }
  };

  // Basket items
  const basketItems = [
    { field: "basketSnacks" as const, label: "Snacks / welcome treats" },
    { field: "basketToiletries" as const, label: "Toiletries set" },
    { field: "basketCard" as const, label: "Welcome card (signed by team)" },
    { field: "basketFlowers" as const, label: "Flowers / plant" },
  ];

  const folderItems = [
    { field: "folderResidentHandbook" as const, label: "Resident Handbook" },
    { field: "folderEmergencyContacts" as const, label: "Emergency Contact form" },
    { field: "folderActivitiesCalendar" as const, label: "Activities Calendar" },
    { field: "folderDiningMenu" as const, label: "Dining Menu" },
    { field: "folderWifiInfo" as const, label: "Wi-Fi / TV info sheet" },
  ];

  const basketDone = basketItems.every((i) => prep?.[i.field]) &&
    (!prep?.basketCustomItem || prep?.basketCustomDone);
  const folderDone = folderItems.every((i) => prep?.[i.field]);
  const shirtDone = prep?.shirtReady ?? false;

  return (
    <div className="space-y-4">
      {/* Shirt */}
      <div className={cn(
        "rounded-xl border p-4 space-y-2 transition-colors",
        shirtDone ? "border-green-300 bg-green-50/50 dark:bg-green-950/20" : "border-border",
      )}>
        <div className="flex items-center gap-2">
          <Shirt className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Welcome Shirt</span>
          {shirtDone && <Badge className="text-xs bg-green-100 text-green-800 border-green-200">Ready</Badge>}
        </div>
        <div className="flex items-center gap-3">
          <div className="text-2xl font-bold text-primary">{resident.shirtSize ?? "—"}</div>
          {!resident.shirtSize && (
            <span className="text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-full border border-amber-200">
              Shirt size not set — check with admissions
            </span>
          )}
        </div>
        <CheckItem
          label="Shirt prepared and ready"
          checked={shirtDone}
          onToggle={() => toggle("shirtReady")}
        />
      </div>

      {/* Welcome Basket */}
      <div className={cn(
        "rounded-xl border p-4 space-y-1 transition-colors",
        basketDone ? "border-green-300 bg-green-50/50 dark:bg-green-950/20" : "border-border",
      )}>
        <div className="flex items-center gap-2 mb-2">
          <Gift className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Welcome Basket</span>
          {basketDone && <Badge className="text-xs bg-green-100 text-green-800 border-green-200">Complete</Badge>}
        </div>
        {basketItems.map((item) => (
          <CheckItem
            key={item.field}
            label={item.label}
            checked={prep?.[item.field] ?? false}
            onToggle={() => toggle(item.field)}
          />
        ))}
        {/* Custom item */}
        {prep?.basketCustomItem ? (
          <CheckItem
            label={prep.basketCustomItem}
            checked={prep?.basketCustomDone ?? false}
            onToggle={() => upsert({ leadId: resident._id, basketCustomDone: !prep?.basketCustomDone })}
          />
        ) : editingCustom ? (
          <div className="flex gap-2 mt-2">
            <Input
              value={customItemText}
              onChange={(e) => setCustomItemText(e.target.value)}
              placeholder="Custom basket item..."
              className="h-8 text-sm"
              onKeyDown={(e) => e.key === "Enter" && saveCustomItem()}
            />
            <Button size="sm" className="h-8" onClick={saveCustomItem}>Add</Button>
          </div>
        ) : (
          <button
            onClick={() => setEditingCustom(true)}
            className="text-xs text-muted-foreground hover:text-foreground mt-1 cursor-pointer"
          >
            + Add custom item
          </button>
        )}
      </div>

      {/* Welcome Folder */}
      <div className={cn(
        "rounded-xl border p-4 space-y-1 transition-colors",
        folderDone ? "border-green-300 bg-green-50/50 dark:bg-green-950/20" : "border-border",
      )}>
        <div className="flex items-center gap-2 mb-2">
          <FolderOpen className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Welcome Folder</span>
          {folderDone && <Badge className="text-xs bg-green-100 text-green-800 border-green-200">Complete</Badge>}
        </div>
        {folderItems.map((item) => (
          <CheckItem
            key={item.field}
            label={item.label}
            checked={prep?.[item.field] ?? false}
            onToggle={() => toggle(item.field)}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Move-In Card (expanded / collapsed)
// ---------------------------------------------------------------------------
function MoveInCard({ entry }: { entry: MoveInEntry }) {
  const { resident, prep } = entry;
  const [expanded, setExpanded] = useState(false);

  const chalkName = resident.chalkName || resident.firstName;
  const allDone =
    (prep?.chalkNameConfirmed ?? false) &&
    (prep?.shirtReady ?? false) &&
    (prep?.basketSnacks ?? false) &&
    (prep?.basketCard ?? false) &&
    (prep?.folderResidentHandbook ?? false);

  return (
    <Card className={cn("transition-all", allDone && "border-green-300")}>
      <CardHeader className="pb-3 pt-4">
        <div
          className="flex items-center justify-between cursor-pointer"
          onClick={() => setExpanded((e) => !e)}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={cn(
              "w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0",
              allDone ? "bg-green-100 text-green-800 dark:bg-green-900/40" : "bg-primary/10 text-primary",
            )}>
              {allDone ? <CheckCircle2 className="w-5 h-5" /> : chalkName[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm">
                {resident.firstName} {resident.lastName}
                {resident.preferredName && resident.preferredName !== resident.firstName && (
                  <span className="text-muted-foreground font-normal ml-1.5">({resident.preferredName})</span>
                )}
              </p>
              <div className="flex items-center gap-2 flex-wrap mt-0.5">
                {resident.unitNumber && (
                  <span className="text-xs text-muted-foreground">Room {resident.unitNumber}</span>
                )}
                {resident.moveInDate && (
                  <span className="text-xs text-muted-foreground">
                    · {format(new Date(resident.moveInDate + "T12:00:00"), "MMM d, yyyy")}
                  </span>
                )}
                {resident.careLevel && (
                  <Badge variant="outline" className="text-xs">{resident.careLevel}</Badge>
                )}
                {allDone && (
                  <Badge className="text-xs bg-green-100 text-green-800 border-green-200">All prep done</Badge>
                )}
              </div>
            </div>
          </div>
          <div className="shrink-0 ml-2 text-muted-foreground">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="pt-0 space-y-4">
          <ChalkNameCard resident={resident} prep={prep} />
          <PrepCard resident={resident} prep={prep} />
        </CardContent>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
function FrontDeskInner() {
  const moveIns = useQuery(api.welcomePrep.listMoveIns);

  if (moveIns === undefined) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
      </div>
    );
  }

  if (moveIns.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon"><Users /></EmptyMedia>
          <EmptyTitle>No current residents</EmptyTitle>
          <EmptyDescription>
            Move-in welcome prep will appear here when residents are marked as Moved In.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  // Sort: not-yet-done first, then alphabetical
  const sorted = [...moveIns].sort((a, b) => {
    const aDone = a.prep?.chalkNameConfirmed && a.prep?.shirtReady && a.prep?.basketCard;
    const bDone = b.prep?.chalkNameConfirmed && b.prep?.shirtReady && b.prep?.basketCard;
    if (aDone && !bDone) return 1;
    if (!aDone && bDone) return -1;
    return a.resident.firstName.localeCompare(b.resident.firstName);
  });

  return (
    <div className="space-y-3">
      {sorted.map((entry) => (
        <MoveInCard key={entry.resident._id} entry={entry as MoveInEntry} />
      ))}
    </div>
  );
}

export default function FrontDeskPage() {
  return (
    <div className="h-full overflow-auto">
      <div className="max-w-2xl mx-auto p-6 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <ConciergeBell className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Front Desk</h1>
            <p className="text-sm text-muted-foreground">Waiting packages and welcome prep for incoming residents</p>
          </div>
        </div>

        <Authenticated>
          <WaitingPackagesPanel />
          <h2 className="text-lg font-semibold pt-2">Move-in prep</h2>
          <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-sm text-amber-800 dark:text-amber-300 space-y-1">
            <p className="font-semibold">How to use this board</p>
            <ul className="list-disc list-inside text-xs space-y-0.5 text-amber-700 dark:text-amber-400">
              <li>Click a resident's row to expand their prep checklist</li>
              <li>The chalk sign shows the exact spelling to use on the welcome board</li>
              <li>Check off the shirt, basket items, and welcome folder as you prepare them</li>
              <li>Items with missing info (shirt size, etc.) are flagged in amber</li>
            </ul>
          </div>
          <FrontDeskInner />
        </Authenticated>
      </div>
    </div>
  );
}
