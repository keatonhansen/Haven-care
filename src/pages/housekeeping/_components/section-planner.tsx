import { useState } from "react";
import { useQuery } from "convex/react";
import { format } from "date-fns";
import { plural } from "@/lib/plural.ts";
import { CalendarDays, LayoutGrid, MessageSquareText, RotateCw, Sparkles, Undo2, UserRound, Wand2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { PlannerData } from "@/convex/housekeepingSections.ts";
import { MAX_SECTIONS, MIN_SECTIONS, rotateZones } from "@/convex/housekeepingSectionsLogic.ts";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { useSectionDraft } from "../_hooks/use-section-draft.ts";
import { suggestedDraft } from "../_lib/sections.ts";
import SectionBoard from "./section-board.tsx";
import { TextMessages, WeeklySchedule } from "./section-schedule.tsx";
import MyDay from "./my-day.tsx";

type View = "my" | "assign" | "week" | "texts";
const COUNTS = Array.from({ length: MAX_SECTIONS - MIN_SECTIONS + 1 }, (_, i) => MIN_SECTIONS + i);

function Planner({ data, preparedBy }: { data: PlannerData; preparedBy: string }) {
  const { draft, update, undo, canUndo, saving, saved, saveNow } = useSectionDraft(data);
  const [view, setView] = useState<View>(data.plan ? "my" : "assign");
  const { confirm, ConfirmDialog } = useConfirm();
  const today = format(new Date(), "yyyy-MM-dd");
  const absences = data.plan?.absences ?? [];
  const n = draft.sections.length;

  const changeCount = async (count: number) => {
    const ok = await confirm({
      title: `Split among ${count} housekeepers?`,
      description: "Apartments and common areas are re-split evenly. Names you've entered stay in order. You can undo this.",
      confirmLabel: "Re-split",
    });
    if (ok) update((d) => suggestedDraft(data.apartments, count, d));
  };

  const reset = async () => {
    const ok = await confirm({ title: "Reset to a suggested split?", description: "Every apartment is re-balanced by weekly cleanings. You can undo this.", confirmLabel: "Reset" });
    if (ok) update((d) => suggestedDraft(data.apartments, d.sections.length, d));
  };

  if (data.apartments.length === 0) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><LayoutGrid /></EmptyMedia>
          <EmptyTitle>No apartments yet</EmptyTitle>
          <EmptyDescription>Add apartments on the census board, or give residents an apartment number, and they'll appear here to split into sections.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      {ConfirmDialog}
      {!saved && data.canEdit && (
        <Alert>
          <Wand2 className="w-4 h-4" />
          <AlertDescription className="flex flex-wrap items-center gap-2 justify-between">
            <span>Here's a suggested split of your {plural(data.apartments.length, "apartment")}, balanced by each resident's cleaning plan. Adjust it, or save it as-is.</span>
            <Button size="sm" className="cursor-pointer" onClick={saveNow}>Use this split</Button>
          </AlertDescription>
        </Alert>
      )}
      {data.unplacedResidents > 0 && (
        <p className="text-xs text-muted-foreground">{data.unplacedResidents} current resident{data.unplacedResidents > 1 ? "s have" : " has"} no apartment number, so they aren't in a section.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {data.canEdit && (
          <>
            <Select value={String(n)} onValueChange={(v) => changeCount(Number(v))}>
              <SelectTrigger className="w-40 cursor-pointer" aria-label="Number of housekeepers"><SelectValue /></SelectTrigger>
              <SelectContent>{COUNTS.map((c) => <SelectItem key={c} value={String(c)}>{plural(c, "housekeeper")}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="secondary" size="sm" className="cursor-pointer" onClick={() => update((d) => ({ ...d, zones: rotateZones(d.zones, d.sections.length) }))} title="Move every common area to the next housekeeper">
              <RotateCw className="w-4 h-4" />Rotate zones
            </Button>
            <Button variant="secondary" size="sm" className="cursor-pointer" disabled={!canUndo} onClick={undo}><Undo2 className="w-4 h-4" />Undo</Button>
            <Button variant="ghost" size="sm" className="cursor-pointer" onClick={reset}>Reset to suggested</Button>
          </>
        )}
        <span className="text-xs text-muted-foreground ml-auto flex items-center gap-1.5">
          {saving ? <><Spinner />Saving</> : saved && data.plan ? `Saved · last change by ${data.plan.updatedByName}` : null}
        </span>
      </div>

      <Tabs value={view} onValueChange={(v) => setView(v as View)}>
        <TabsList className="h-11 w-full sm:w-auto grid grid-cols-4 sm:inline-flex">
          <TabsTrigger value="my" className="cursor-pointer px-3"><UserRound className="w-4 h-4" /><span className="hidden sm:inline">My day</span><span className="sm:hidden">Day</span></TabsTrigger>
          <TabsTrigger value="assign" className="cursor-pointer px-3"><LayoutGrid className="w-4 h-4" />Assign</TabsTrigger>
          <TabsTrigger value="week" className="cursor-pointer px-3"><CalendarDays className="w-4 h-4" />Week</TabsTrigger>
          <TabsTrigger value="texts" className="cursor-pointer px-3"><MessageSquareText className="w-4 h-4" />Texts</TabsTrigger>
        </TabsList>
        <TabsContent value="my" className="pt-4"><MyDay data={data} draft={draft} absences={absences} canEditPlan={data.canEdit} /></TabsContent>
        <TabsContent value="assign" className="pt-4">
          {!data.canEdit && <p className="text-sm text-muted-foreground pb-3">Only housekeeping leads, nurses and admins can move apartments.</p>}
          <SectionBoard draft={draft} apartments={data.apartments} staff={data.staff} canEdit={data.canEdit} update={update} />
        </TabsContent>
        <TabsContent value="week" className="pt-4"><WeeklySchedule draft={draft} apartments={data.apartments} absences={absences} today={today} preparedBy={preparedBy} /></TabsContent>
        <TabsContent value="texts" className="pt-4"><TextMessages draft={draft} apartments={data.apartments} absences={absences} today={today} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function SectionPlanner({ locationId }: { locationId: Id<"locations"> | undefined }) {
  const data = useQuery(api.housekeepingSections.planner, { locationId });
  const me = useQuery(api.users.getCurrentUser);
  if (data === undefined) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-3 md:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-64 w-full" />)}</div>
      </div>
    );
  }
  if (data === null) {
    return (
      <Empty className="border rounded-xl">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Sparkles /></EmptyMedia>
          <EmptyTitle>Pick a community</EmptyTitle>
          <EmptyDescription>Sections are planned for one community at a time.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent />
      </Empty>
    );
  }
  // Re-mount per community so the local draft starts from that community's plan
  return <Planner key={data.locationId} data={data} preparedBy={me?.name ?? me?.email ?? "Staff"} />;
}
