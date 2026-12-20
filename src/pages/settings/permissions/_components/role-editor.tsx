import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { FunctionReturnType } from "convex/server";
import { LEVEL_LABELS, type AreaKey, type Level, type RoleKey } from "@/convex/permissionsLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";
import { cn } from "@/lib/utils.ts";
import { CHANGED_BADGE, LEVEL_TONE_ON } from "@/lib/permission-levels.ts";

type Overview = NonNullable<FunctionReturnType<typeof api.permissions.overview>>;
type Props = { data: Overview; role: RoleKey };

/** Every area for one role, with a level picker per row. */
export default function RoleEditor({ data, role }: Props) {
  const setLevel = useMutation(api.permissions.set);
  const resetRole = useMutation(api.permissions.resetRole);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);

  const row = data.roles.find((r) => r.role === role);
  if (!row) return null;
  const locationId = data.locationId ?? undefined;
  const groups = [...new Set(data.areas.map((a) => a.group))];
  const resetTarget = data.locationId ? "the company setting" : "the default";

  const change = async (area: AreaKey, label: string, level: Level) => {
    setBusy(area);
    try {
      await setLevel({ locationId, role, area, level });
      toast.success(`${row.label}: ${label} set to ${LEVEL_LABELS[level]}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't change that permission"));
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    const ok = await confirm({
      title: `Reset ${row.label} permissions?`,
      description: `All ${row.changes} change${row.changes === 1 ? "" : "s"} made here for ${row.label} will go back to ${resetTarget}.`,
      confirmLabel: "Reset",
      destructive: true,
    });
    if (!ok) return;
    try {
      await resetRole({ locationId, role });
      toast.success(`${row.label} reset to ${resetTarget}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't reset that role"));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-48">
          <h2 className="text-lg font-semibold">{row.label}</h2>
          <p className="text-xs text-muted-foreground">
            {!row.editable
              ? row.role === "corporate"
                ? "Corporate always keeps full access so the company can't be locked out."
                : "Only corporate can change the Admin role."
              : row.changes > 0
                ? `${row.changes} change${row.changes === 1 ? "" : "s"} from ${resetTarget}.`
                : `Matches ${resetTarget}.`}
          </p>
        </div>
        {row.editable && row.changes > 0 && (
          <Button size="sm" variant="secondary" className="cursor-pointer" onClick={reset}>
            <RotateCcw className="size-4" /> Reset to default
          </Button>
        )}
      </div>

      {groups.map((group) => (
        <section key={group} className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group}</p>
          <ul className="divide-y border rounded-lg">
            {data.areas.filter((a) => a.group === group).map((a) => {
              const cell = row.levels.find((l) => l.area === a.key);
              if (!cell) return null;
              const meaning = cell.level === "none" ? "Can't open this area" : (a.means[cell.level] ?? "Can see this area but not change it");
              return (
                <li key={a.key} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{a.label}</span>
                      {cell.setHere && (
                        <Badge className={cn("text-[10px]", CHANGED_BADGE)}>
                          Changed (was {LEVEL_LABELS[cell.inherited].toLowerCase()})
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground text-pretty">{meaning}</p>
                  </div>
                  <ToggleGroup
                    type="single"
                    size="sm"
                    value={cell.level}
                    disabled={!row.editable || busy === a.key || a.choices.length < 2}
                    onValueChange={(v) => v && v !== cell.level && change(a.key, a.label, v as Level)}
                    className="shrink-0 rounded-md border"
                    aria-label={`${a.label} access for ${row.label}`}
                  >
                    {a.choices.map((c) => (
                      <ToggleGroupItem
                        key={c}
                        value={c}
                        title={c === "none" ? "No access" : (a.means[c] ?? "See but not change")}
                        className={cn("cursor-pointer px-2.5 text-xs font-medium", LEVEL_TONE_ON[c])}
                      >
                        {LEVEL_LABELS[c]}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {ConfirmDialog}
    </div>
  );
}
