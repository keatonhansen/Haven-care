import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { ArrowLeft, Cable, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { SystemKey } from "@/convex/integrationsLogic.ts";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import SystemCard from "./_components/system-card.tsx";
import SetupDialog from "./_components/setup-dialog.tsx";
import SyncLog from "./_components/sync-log.tsx";

export default function IntegrationsPage() {
  const { isCorporate, homeId, choose } = useHomeCommunity();
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");
  const data = useQuery(api.integrations.overview, { locationId: isCorporate ? homeId : undefined });
  const [editing, setEditing] = useState<SystemKey | null>(null);

  if (data === null) {
    return (
      <div className="p-6 max-w-xl mx-auto">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
            <EmptyTitle>No access</EmptyTitle>
            <EmptyDescription>Ask your administrator if you need to see software connections.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const editingRow = data?.systems.find((s) => s.key === editing);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <Link to="/settings" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer">
            <ArrowLeft className="size-3" /> Settings
          </Link>
          <h1 className="text-xl font-bold flex items-center gap-2 pt-1">
            <Cable className="size-5 text-primary" /> Software Connections
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Track the outside software each community uses and get each one ready to connect.
          </p>
        </div>
        {isCorporate && data && (
          <Select value={data.locationId} onValueChange={(v) => choose(v as Id<"locations">)}>
            <SelectTrigger className="w-56 cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              {locations?.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0 text-primary" />
        <p className="text-pretty">
          Nothing is sent to these systems yet. Once a vendor confirms access and, for health information, signs a business
          associate agreement, the connection can be built. Vendors without a connection can still be worked by spreadsheet, fax or email.
        </p>
      </div>

      {data === undefined ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-60" />)}
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {data.systems.map((s) => (
              <SystemCard key={s.key} system={s} locationId={data.locationId} canManage={data.canManage} onSetUp={() => setEditing(s.key)} />
            ))}
          </div>
          <SyncLog events={data.events} />
        </>
      )}

      {editingRow && data && (
        <SetupDialog key={editingRow.key} system={editingRow} locationId={data.locationId} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
