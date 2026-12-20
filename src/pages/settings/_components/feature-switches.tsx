import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Power, RotateCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { FeatureKey } from "@/convex/featuresLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useConfirm } from "@/hooks/use-confirm.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const COMPANY = "company";

/** Admins switch optional sections on or off for their community; corporate also sets the default. */
export default function FeatureSwitches({ isCorporate }: { isCorporate: boolean }) {
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");
  const [scope, setScope] = useState<string>(COMPANY);
  const locationId = isCorporate ? (scope === COMPANY ? undefined : (scope as Id<"locations">)) : undefined;
  const data = useQuery(api.features.overview, { locationId });
  const setFeature = useMutation(api.features.set);
  const { confirm, ConfirmDialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);

  if (data === null) return null;

  const isCompany = !!data && !data.locationId;
  const where = isCompany ? "every community that hasn't chosen its own setting" : data?.locationName ?? "this community";

  const change = async (feature: FeatureKey, label: string, enabled: boolean | null) => {
    if (enabled === false) {
      const ok = await confirm({
        title: `Turn off ${label}?`,
        description: `It will disappear from the menu for ${where}, and staff won't be able to open it. Nothing is deleted, so turning it back on brings everything back.`,
        confirmLabel: "Turn off",
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy(feature);
    try {
      await setFeature({ locationId: data?.locationId ?? undefined, feature, enabled });
      toast.success(enabled === null ? `${label} now follows the company default` : `${label} turned ${enabled ? "on" : "off"}`);
    } catch (e) {
      toast.error(errorText(e, "Couldn't change that setting"));
    } finally {
      setBusy(null);
    }
  };

  const groups = data ? [...new Set(data.features.map((f) => f.group))] : [];
  const offCount = data?.features.filter((f) => !f.enabled).length ?? 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-56">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Power className="w-4 h-4 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">Sections On / Off</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Hide sections a community doesn't use. Turned-off sections leave the menu and can't be opened. Their records are kept.
              </CardDescription>
            </div>
          </div>
          {isCorporate && (
            <Select value={scope} onValueChange={setScope}>
              <SelectTrigger className="w-52 cursor-pointer"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={COMPANY}>Company default (all)</SelectItem>
                {locations?.map((l) => <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {data === undefined ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {isCompany
                ? "Defaults for every community. A community's own choice overrides these."
                : `Settings for ${data.locationName}.`}{" "}
              {offCount > 0 ? `${offCount} section${offCount === 1 ? " is" : "s are"} off.` : "Everything is on."}
            </p>
            {groups.map((group) => (
              <div key={group} className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group}</p>
                <ul className="divide-y border rounded-lg">
                  {data.features.filter((f) => f.group === group).map((f) => (
                    <li key={f.key} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{f.label}</span>
                          {!isCompany && !f.overridden && <Badge variant="secondary" className="text-[10px]">Company default</Badge>}
                          {!isCompany && f.overridden && f.enabled !== f.companyOn && (
                            <Badge className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Set here</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground text-pretty">{f.description}</p>
                        {f.updatedByName && f.updatedAt && (
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Changed by {f.updatedByName} {formatDistanceToNow(new Date(f.updatedAt), { addSuffix: true })}
                          </p>
                        )}
                      </div>
                      {!isCompany && f.overridden && (
                        <Button
                          size="icon" variant="ghost" className="cursor-pointer shrink-0"
                          aria-label={`Use the company default for ${f.label}`} title="Use company default"
                          disabled={busy === f.key}
                          onClick={() => change(f.key, f.label, null)}
                        >
                          <RotateCcw className="size-4" />
                        </Button>
                      )}
                      <Switch
                        checked={f.enabled}
                        disabled={busy === f.key}
                        onCheckedChange={(on) => change(f.key, f.label, on)}
                        aria-label={`${f.label} ${f.enabled ? "on" : "off"}`}
                        className="cursor-pointer"
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </CardContent>
      {ConfirmDialog}
    </Card>
  );
}
