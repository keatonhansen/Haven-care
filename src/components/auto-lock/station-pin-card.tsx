import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { format } from "date-fns";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { PIN_LOCK_MINUTES } from "@/convex/autoLockLogic.ts";
import { pinProblem } from "@/convex/securityLogic.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusBadge } from "@/components/status-badge.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

const errorText = (e: unknown, fallback: string) =>
  e instanceof ConvexError && typeof (e.data as { message?: unknown })?.message === "string" ? (e.data as { message: string }).message : fallback;

/** My Profile: the 4-digit PIN that unlocks a shared station after it locks. */
export default function StationPinCard() {
  const status = useQuery(api.security.pinStatus);
  const setPin = useMutation(api.security.setPin);
  const removePin = useMutation(api.security.removePin);
  const [editing, setEditing] = useState(false);
  const [pin, setPinValue] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  if (status === undefined) return <Skeleton className="h-36 w-full" />;
  if (status === null) return null;

  const save = async () => {
    const problem = pinProblem(pin) ?? (pin !== confirm ? "The two PINs don't match" : null);
    if (problem) return void toast.error(problem);
    setSaving(true);
    try {
      await setPin({ pin });
      toast.success("Station PIN saved");
      setEditing(false);
      setPinValue("");
      setConfirm("");
    } catch (e) {
      toast.error(errorText(e, "Couldn't save your PIN"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await removePin({});
      toast.success("Station PIN removed");
    } catch (e) {
      toast.error(errorText(e, "Couldn't remove your PIN"));
    }
  };

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base"><KeyRound className="size-4" />Station unlock PIN</CardTitle>
          <CardDescription>
            Shared stations lock after {PIN_LOCK_MINUTES} minutes idle. Your PIN unlocks them without signing in again.
          </CardDescription>
        </div>
        {status.hasPin
          ? <StatusBadge tone={status.lockedOut ? "warning" : "success"}>{status.lockedOut ? "Locked, reset needed" : "PIN set"}</StatusBadge>
          : <StatusBadge tone="info">No PIN</StatusBadge>}
      </CardHeader>
      <CardContent className="space-y-3">
        {editing ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pin-new">New PIN</Label>
              <Input id="pin-new" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPinValue(digits(e.target.value))} placeholder="4 digits" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pin-confirm">Confirm PIN</Label>
              <Input id="pin-confirm" type="password" inputMode="numeric" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(digits(e.target.value))} placeholder="4 digits" />
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <Button onClick={save} disabled={saving} className="cursor-pointer">{saving && <Spinner />}Save PIN</Button>
              <Button variant="ghost" onClick={() => setEditing(false)} className="cursor-pointer">Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setEditing(true)} className="cursor-pointer">{status.hasPin ? "Change PIN" : "Set a PIN"}</Button>
            {status.hasPin && <Button variant="ghost" onClick={remove} className="cursor-pointer">Remove PIN</Button>}
            {status.updatedAt && <span className="text-xs text-muted-foreground">Last changed {format(new Date(status.updatedAt), "MMM d, yyyy")}</span>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
