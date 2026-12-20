import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { plural } from "@/lib/plural.ts";
import { Lock, RotateCcw } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { IDLE_CHOICES, describeRule, type AppliesTo, type AutoLockRule } from "@/convex/autoLockLogic.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { errorText } from "@/pages/time-clock/_lib/format.ts";

const COMPANY = "company";
const minutesLabel = (m: number) => (m === 0 ? "Never" : m === 60 ? "1 hour" : plural(m, "minute"));

/** Admins choose how long a device can sit idle before staff are signed out. */
export default function AutoLockCard({ isCorporate }: { isCorporate: boolean }) {
  const locations = useQuery(api.locations.list, isCorporate ? {} : "skip");
  const [scope, setScope] = useState<string>(COMPANY);
  const locationId = isCorporate && scope !== COMPANY ? (scope as Id<"locations">) : undefined;
  const data = useQuery(api.autoLock.overview, { locationId });
  const setRule = useMutation(api.autoLock.set);
  const [busy, setBusy] = useState(false);

  if (data === null) return null;

  const save = async (rule: AutoLockRule | null) => {
    setBusy(true);
    try {
      await setRule({ locationId: data?.locationId ?? undefined, rule });
      toast.success(rule ? `Saved: ${describeRule(rule).toLowerCase()}` : "Now follows the company default");
    } catch (e) {
      toast.error(errorText(e, "Couldn't save auto sign-out"));
    } finally {
      setBusy(false);
    }
  };

  const isCompany = !!data && !data.locationId;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-56">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">Auto Sign-Out</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Signs staff out of idle devices so the next person can't see resident information. A 60-second warning shows first.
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
      <CardContent className="space-y-4">
        {data === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{isCompany ? "Default for every community that hasn't chosen its own." : `Settings for ${data.locationName}.`}</span>
              {!isCompany && !data.overridden && <Badge variant="secondary" className="text-[10px]">Company default</Badge>}
              {!isCompany && data.overridden && <Badge className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Set here</Badge>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Sign out after</Label>
                <Select
                  value={String(data.rule.idleMinutes)}
                  disabled={busy}
                  onValueChange={(v) => save({ ...data.rule, idleMinutes: Number(v) })}
                >
                  <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {IDLE_CHOICES.map((m) => <SelectItem key={m} value={String(m)}>{m === 0 ? "Never" : `${minutesLabel(m)} idle`}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Applies to</Label>
                <Select
                  value={data.rule.appliesTo}
                  disabled={busy || data.rule.idleMinutes === 0}
                  onValueChange={(v) => save({ ...data.rule, appliesTo: v as AppliesTo })}
                >
                  <SelectTrigger className="cursor-pointer"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="shared">Shared devices only</SelectItem>
                    <SelectItem value="all">Every device</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="bg-muted/50 rounded-lg p-3 text-xs text-muted-foreground space-y-1">
              <p>
                <span className="font-medium text-foreground">Shared devices:</span> staff turn on <span className="font-medium text-foreground">Shared device</span> at the bottom of the menu on nurse-station tablets and front desk computers. It stays on for everyone who uses that device.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {!isCompany && data.overridden && (
                <Button size="sm" variant="ghost" className="cursor-pointer" disabled={busy} onClick={() => save(null)}>
                  <RotateCcw className="size-3.5" /> Use company default ({describeRule(data.companyRule).toLowerCase()})
                </Button>
              )}
              {data.updatedByName && data.updatedAt && (
                <p className="text-[11px] text-muted-foreground">
                  Changed by {data.updatedByName} {formatDistanceToNow(new Date(data.updatedAt), { addSuffix: true })}
                </p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
