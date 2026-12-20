import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { ArrowLeft, KeyRound, ShieldAlert } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { LEVELS, LEVEL_LABELS, type RoleKey } from "@/convex/permissionsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { cn } from "@/lib/utils.ts";
import RoleEditor from "./_components/role-editor.tsx";
import PermissionGrid from "./_components/permission-grid.tsx";
import { COMPANY, LEVEL_TONE } from "@/lib/permission-levels.ts";

export default function PermissionsPage() {
  const me = useQuery(api.users.getCurrentUser);
  const isCorporate = me?.role === "corporate";
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");
  const [scope, setScope] = useState<string>(COMPANY);
  const locationId = isCorporate && scope !== COMPANY ? (scope as Id<"locations">) : undefined;
  const data = useQuery(api.permissions.overview, me ? { locationId } : "skip");
  const [role, setRole] = useState<RoleKey>("nursing");
  const [tab, setTab] = useState("role");

  const pick = (r: RoleKey) => {
    setRole(r);
    setTab("role");
  };

  if (data === null) {
    return (
      <div className="p-6 max-w-xl mx-auto">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ShieldAlert /></EmptyMedia>
            <EmptyTitle>Administrators only</EmptyTitle>
            <EmptyDescription>Ask your administrator if you need different access.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-60">
          <Link to="/settings" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer">
            <ArrowLeft className="size-3" /> Settings
          </Link>
          <h1 className="text-xl font-bold flex items-center gap-2 pt-1">
            <KeyRound className="size-5 text-primary" /> Role Permissions
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Choose what each role can do in each area. The server enforces these, so hidden buttons can't be worked around.
          </p>
        </div>
        {isCorporate && (
          <Select value={scope} onValueChange={setScope}>
            <SelectTrigger className="w-56 cursor-pointer"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPANY}>Company-wide (all)</SelectItem>
              {locations?.map((l) => <SelectItem key={l._id} value={l._id}>{l.name} only</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {LEVELS.map((l) => (
          <span key={l} className={cn("rounded px-2 py-0.5 font-medium", LEVEL_TONE[l])}>{LEVEL_LABELS[l]}</span>
        ))}
        <span className="text-muted-foreground">
          {data?.locationId
            ? `Changes apply to ${data.locationName} only and override the company-wide setting.`
            : isCorporate
              ? "Company-wide settings apply to every community that hasn't changed its own."
              : ""}
        </span>
      </div>

      {data === undefined ? (
        <div className="grid md:grid-cols-[14rem_1fr] gap-4">
          <Skeleton className="h-96" />
          <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="role" className="cursor-pointer">By role</TabsTrigger>
            <TabsTrigger value="grid" className="cursor-pointer">Full grid</TabsTrigger>
          </TabsList>
          <TabsContent value="role" className="pt-3">
            <div className="grid md:grid-cols-[14rem_1fr] gap-4 items-start">
              <div className="md:hidden">
                <Select value={role} onValueChange={(v) => setRole(v as RoleKey)}>
                  <SelectTrigger className="w-full cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {data.roles.map((r) => <SelectItem key={r.role} value={r.role}>{r.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Card className="hidden md:block py-2 sticky top-4">
                <CardContent className="px-2">
                  <nav className="flex flex-col">
                    {data.roles.map((r) => (
                      <button
                        key={r.role}
                        type="button"
                        onClick={() => setRole(r.role)}
                        className={cn(
                          "cursor-pointer flex items-center justify-between rounded-md px-3 py-1.5 text-sm text-left",
                          role === r.role ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted",
                        )}
                      >
                        {r.label}
                        {r.changes > 0 && <Badge variant="secondary" className="text-[10px]">{r.changes}</Badge>}
                      </button>
                    ))}
                  </nav>
                </CardContent>
              </Card>
              <RoleEditor data={data} role={role} />
            </div>
          </TabsContent>
          <TabsContent value="grid" className="pt-3">
            <PermissionGrid data={data} onPick={pick} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
