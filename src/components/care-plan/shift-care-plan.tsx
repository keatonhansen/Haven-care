import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { toast } from "sonner";
import { ChevronDown, History, ListPlus, Pencil, Plus, RotateCcw, CircleCheckBig, ClipboardList } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import type { ResolvedItem } from "@/convex/carePlanItems.ts";
import { MAX_COUNTED_CHARTS } from "@/convex/carePlanItems.ts";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { cn } from "@/lib/utils.ts";
import { ASSIST_LABELS, CARE_TYPE_ICONS, CARE_TYPE_LABELS, shiftSummary } from "@/lib/care-labels.ts";
import PlanItemDialog from "./plan-item-dialog.tsx";

const errorText = (err: unknown, fallback: string) =>
  err instanceof ConvexError ? (err.data as { message: string }).message : fallback;

function ItemDetails({ item }: { item: Doc<"care_tasks"> }) {
  const extras = [item.frequency, item.assistLevel ? ASSIST_LABELS[item.assistLevel] : null].filter(Boolean);
  return (
    <div className="min-w-0 flex-1 space-y-0.5">
      <p className="text-sm font-medium break-words">{item.label}</p>
      {item.goal && <p className="text-xs text-muted-foreground break-words"><span className="font-medium text-foreground/80">Goal:</span> {item.goal}</p>}
      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
        <Badge variant="secondary" className="text-[11px]">{CARE_TYPE_LABELS[item.type].replace(" (track intake)", "")}</Badge>
        <Badge className="text-[11px] bg-primary/10 text-primary">{shiftSummary(item.shifts)}</Badge>
        {extras.length > 0 && <span className="text-xs text-muted-foreground">{extras.join(" · ")}</span>}
      </div>
      {item.instructions && <p className="text-xs text-muted-foreground break-words pt-0.5">{item.instructions}</p>}
    </div>
  );
}

function ActiveItem({ item, canEdit, onEdit }: { item: Doc<"care_tasks">; canEdit: boolean; onEdit: () => void }) {
  const resolve = useMutation(api.careCharting.removeTask);
  const { confirm, ConfirmDialog } = useConfirm();
  const Icon = CARE_TYPE_ICONS[item.type];

  const handleResolve = async () => {
    const ok = await confirm({
      title: `Resolve "${item.label}"?`,
      description: "It stops appearing on caregivers' shift lists. Its charting history is kept and you can reopen it later.",
      confirmLabel: "Resolve",
    });
    if (!ok) return;
    try {
      await resolve({ id: item._id });
      toast.success("Care plan item resolved");
    } catch (err) {
      toast.error(errorText(err, "Couldn't resolve the item"));
    }
  };

  return (
    <div className="flex items-start gap-3 py-3">
      <div className="rounded-full bg-primary/10 p-2 shrink-0"><Icon className="w-4 h-4 text-primary" /></div>
      <ItemDetails item={item} />
      {canEdit && (
        <div className="flex gap-1 shrink-0">
          <Button variant="ghost" size="icon" onClick={onEdit} className="h-9 w-9 cursor-pointer" aria-label={`Edit ${item.label}`}>
            <Pencil className="w-4 h-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={handleResolve} className="h-9 w-9 cursor-pointer" aria-label={`Resolve ${item.label}`} title="Resolve">
            <CircleCheckBig className="w-4 h-4" />
          </Button>
        </div>
      )}
      {ConfirmDialog}
    </div>
  );
}

function ResolvedRow({ item, canEdit }: { item: ResolvedItem; canEdit: boolean }) {
  const reopen = useMutation(api.carePlanItems.reopen);
  const [busy, setBusy] = useState(false);
  const Icon = CARE_TYPE_ICONS[item.type];
  const charted = item.timesCharted >= MAX_COUNTED_CHARTS ? `${MAX_COUNTED_CHARTS}+` : String(item.timesCharted);

  const handleReopen = async () => {
    setBusy(true);
    try {
      await reopen({ id: item._id });
      toast.success("Back on the care plan");
    } catch (err) {
      toast.error(errorText(err, "Couldn't reopen the item"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-start gap-3 py-3 opacity-80">
      <div className="rounded-full bg-muted p-2 shrink-0"><Icon className="w-4 h-4 text-muted-foreground" /></div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium break-words text-muted-foreground">{item.label}</p>
        <p className="text-xs text-muted-foreground">
          {[
            item.deactivatedAt ? `Resolved ${format(new Date(item.deactivatedAt), "MMM d, yyyy")}` : "Resolved",
            item.resolvedByName ? `by ${item.resolvedByName}` : null,
          ].filter(Boolean).join(" ")}
          {" · "}Charted {charted} time{item.timesCharted === 1 ? "" : "s"}
        </p>
      </div>
      {canEdit && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={handleReopen} className="shrink-0 cursor-pointer">
          <RotateCcw className="w-3.5 h-3.5 mr-1" />Reopen
        </Button>
      )}
    </div>
  );
}

type Props = { leadId: Id<"leads">; canEdit: boolean; className?: string };

/** A resident's shift care plan: the items caregivers chart each shift, plus resolved history. */
export default function ShiftCarePlan({ leadId, canEdit, className }: Props) {
  const plan = useQuery(api.carePlanItems.forResident, { leadId });
  const addDefaults = useMutation(api.careCharting.addDefaultTasks);
  const [editing, setEditing] = useState<Doc<"care_tasks"> | "new" | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDefaults = async () => {
    setBusy(true);
    try {
      const n = await addDefaults({ leadId });
      toast.success(n ? `Added ${n} standard items` : "All standard items are already on the plan");
    } catch (err) {
      toast.error(errorText(err, "Couldn't add items"));
    } finally {
      setBusy(false);
    }
  };

  if (plan === undefined) {
    return <div className={cn("space-y-2", className)}>{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  }
  if (plan === null) {
    return <p className={cn("text-sm text-muted-foreground", className)}>Only caregivers and nurses at this community can see the shift care plan.</p>;
  }

  return (
    <div className={cn("space-y-3", className)}>
      {plan.active.length === 0 ? (
        <Empty className="border rounded-xl py-8">
          <EmptyHeader>
            <EmptyMedia variant="icon"><ClipboardList /></EmptyMedia>
            <EmptyTitle>No active care plan items</EmptyTitle>
            <EmptyDescription>Items you add here appear on caregivers' charting list for the shift you choose.</EmptyDescription>
          </EmptyHeader>
          {canEdit && (
            <EmptyContent className="flex-row flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer"><Plus className="w-4 h-4 mr-1" />Add item</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={handleDefaults} className="cursor-pointer">
                <ListPlus className="w-4 h-4 mr-1" />Add standard daily care
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <>
          <div className="divide-y rounded-xl border px-3">
            {plan.active.map((item) => <ActiveItem key={item._id} item={item} canEdit={canEdit} onEdit={() => setEditing(item)} />)}
          </div>
          {canEdit && (
            <div className="flex gap-2 flex-wrap">
              <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer"><Plus className="w-4 h-4 mr-1" />Add item</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={handleDefaults} className="cursor-pointer">
                <ListPlus className="w-4 h-4 mr-1" />Add standard daily care
              </Button>
            </div>
          )}
        </>
      )}

      {plan.resolved.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground cursor-pointer">
            <History className="w-4 h-4" />Resolved items ({plan.resolved.length})
            <ChevronDown className="w-4 h-4 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="divide-y rounded-xl border px-3 mt-2">
              {plan.resolved.map((item) => <ResolvedRow key={item._id} item={item} canEdit={canEdit} />)}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      {editing && (
        <PlanItemDialog open onClose={() => setEditing(null)} leadId={leadId} item={editing === "new" ? null : editing} />
      )}
    </div>
  );
}
