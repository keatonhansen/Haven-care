import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { format } from "date-fns";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { LEVEL_LABELS, type AreaKey } from "@/convex/permissionsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { LEVEL_TONE, CHANGED_BADGE } from "@/lib/permission-levels.ts";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import GrantForm from "./grant-form.tsx";

/** One person's access: personal changes at the top, then every area with what they can do. */
export default function AccessDialog({ user, onClose }: { user: Doc<"users">; onClose: () => void }) {
  const data = useQuery(api.staffPermissions.forUser, { userId: user._id });
  const remove = useMutation(api.staffPermissions.remove);
  const { confirm, ConfirmDialog } = useConfirm();
  const [adding, setAdding] = useState(false);

  const changes = data?.areas.filter((a) => a.override) ?? [];
  const groups = [...new Set(data?.areas.map((a) => a.group) ?? [])];

  const drop = async (area: AreaKey, label: string) => {
    const ok = await confirm({
      title: `Remove personal access to ${label}?`,
      description: `${data?.name ?? "They"} will go back to what their role gives.`,
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    try {
      await remove({ userId: user._id, area });
      toast.success("Personal change removed");
    } catch (e) {
      toast.error(errorText(e, "Couldn't remove that change"));
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="size-4 text-primary" /> Access for {user.name ?? "staff member"}</DialogTitle>
          <DialogDescription>
            Personal changes replace what their role gives in that area. Role-wide rules live in Settings → Role Permissions.
          </DialogDescription>
        </DialogHeader>

        {data === undefined ? (
          <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : data === null ? (
          <p className="text-sm text-muted-foreground">You can't view this person's access.</p>
        ) : (
          <div className="space-y-5">
            {data.blocked && <p className="text-sm rounded-md bg-muted px-3 py-2 text-muted-foreground">{data.blocked}</p>}

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Personal changes</p>
                {!data.blocked && !adding && (
                  <Button size="sm" variant="secondary" className="cursor-pointer" onClick={() => setAdding(true)}>
                    <Plus className="size-4" /> Add change
                  </Button>
                )}
              </div>
              {adding && <GrantForm userId={user._id} areas={data.areas} onDone={() => setAdding(false)} />}
              {changes.length === 0 ? (
                !adding && <p className="text-xs text-muted-foreground">None. They have exactly what their role gives.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {changes.map((a) => {
                    const o = a.override!;
                    return (
                      <li key={a.key} className={cn("flex items-start gap-3 px-3 py-2.5", !o.active && "opacity-60")}>
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium">{a.label}</span>
                            <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", LEVEL_TONE[o.level])}>{LEVEL_LABELS[o.level]}</span>
                            <span className="text-[11px] text-muted-foreground">role gives {LEVEL_LABELS[a.roleLevel].toLowerCase()}</span>
                            {!o.active && <Badge variant="secondary" className="text-[10px]">Ended</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {o.expiresAt ? `${o.active ? "Until" : "Ended"} ${format(new Date(o.expiresAt), "MMM d, yyyy")}` : "Until removed"}
                            {o.reason ? ` · ${o.reason}` : ""} · by {o.updatedByName}
                          </p>
                        </div>
                        {!data.blocked && (
                          <Button size="icon" variant="ghost" className="size-8 cursor-pointer" onClick={() => drop(a.key, a.label)} aria-label={`Remove ${a.label}`}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <p className="text-sm font-semibold">What they can do now</p>
              {groups.map((g) => (
                <div key={g} className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {data.areas.filter((a) => a.group === g).map((a) => (
                      <span
                        key={a.key}
                        className={cn("rounded px-2 py-0.5 text-xs", LEVEL_TONE[a.level], a.override?.active && CHANGED_BADGE)}
                        title={a.override?.active ? `Personal change (role gives ${LEVEL_LABELS[a.roleLevel].toLowerCase()})` : "From their role"}
                      >
                        {a.label}: <span className="font-semibold">{LEVEL_LABELS[a.level]}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              <p className="text-[11px] text-muted-foreground">Amber items are personal changes.</p>
            </section>
          </div>
        )}
        {ConfirmDialog}
      </DialogContent>
    </Dialog>
  );
}
