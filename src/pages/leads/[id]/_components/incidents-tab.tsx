import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.js";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty";
import { AlertTriangle, PlusCircle } from "lucide-react";
import { IncidentCard, type Incident } from "@/pages/incidents/page.tsx";
import IncidentDialog from "@/pages/incidents/_components/incident-dialog.tsx";

export default function IncidentsTab({ leadId }: { leadId: Id<"leads"> }) {
  const incidents = useQuery(api.incidents.listForLead, { leadId });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<Incident | null>(null);

  function openNew() { setEditItem(null); setDialogOpen(true); }
  function openEdit(i: Incident) { setEditItem(i); setDialogOpen(true); }

  if (incidents === undefined) {
    return (
      <div className="space-y-3 p-4">
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold">Incident Reports</div>
          <div className="text-xs text-muted-foreground">{incidents.length} total</div>
        </div>
        <Button size="sm" onClick={openNew} className="cursor-pointer">
          <PlusCircle className="w-4 h-4 mr-1" /> Log Incident
        </Button>
      </div>

      {incidents.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><AlertTriangle /></EmptyMedia>
            <EmptyTitle>No incidents logged</EmptyTitle>
            <EmptyDescription>Log falls, medication errors, or behavioral incidents</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={openNew} className="cursor-pointer">Log Incident</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-3">
          {incidents.map((i) => (
            <IncidentCard key={i._id} incident={i as Incident} onEdit={() => openEdit(i as Incident)} />
          ))}
        </div>
      )}

      <IncidentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        initial={editItem}
        defaultLeadId={leadId}
      />
    </div>
  );
}
