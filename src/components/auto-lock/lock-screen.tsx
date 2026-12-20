import { useState } from "react";
import { useMutation } from "convex/react";
import { Lock, LogOut } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import NameAvatar from "@/components/name-avatar.tsx";
import { StatusBanner } from "@/components/status-badge.tsx";

type Props = { name: string | undefined; lockedOut: boolean; onUnlock: () => void; onSignOut: () => void };

/** Full-screen lock on a shared station. Covers everything so resident details aren't visible. */
export default function LockScreen({ name, lockedOut: initiallyLockedOut, onUnlock, onSignOut }: Props) {
  const verify = useMutation(api.security.verifyPin);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lockedOut, setLockedOut] = useState(initiallyLockedOut);

  const tryPin = async (value: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await verify({ pin: value });
      if (res.ok) return onUnlock();
      setPin("");
      if (res.lockedOut) setLockedOut(true);
      else setMessage(`Wrong PIN. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "try" : "tries"} left.`);
    } catch {
      setMessage("Couldn't check your PIN. Check the connection and try again.");
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="lock-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-xl px-4">
      <div className="w-full max-w-xs space-y-6 text-center">
        <div className="relative mx-auto w-fit">
          <NameAvatar name={name} className="size-16 text-lg" />
          <span className="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground ring-4 ring-background">
            <Lock className="size-3.5" />
          </span>
        </div>
        <div>
          <h2 id="lock-title" className="font-serif text-xl font-semibold">Station locked</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {name ? `${name.split(" ")[0]}, enter` : "Enter"} your 4-digit PIN to pick up where you left off.
          </p>
        </div>

        {lockedOut ? (
          <StatusBanner tone="warning">Too many wrong tries. Sign out and sign back in, then reset your PIN in My Profile.</StatusBanner>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <InputOTP
              maxLength={4}
              value={pin}
              onChange={(v) => setPin(v.replace(/\D/g, ""))}
              onComplete={(v: string) => void tryPin(v)}
              disabled={busy}
              autoFocus
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="PIN"
            >
              <InputOTPGroup>
                {[0, 1, 2, 3].map((i) => <InputOTPSlot key={i} index={i} className="size-12 text-lg" />)}
              </InputOTPGroup>
            </InputOTP>
            <p className="min-h-5 text-sm text-amber-800" role="status">{busy ? <Spinner className="mx-auto" /> : message}</p>
          </div>
        )}

        <Button variant="ghost" onClick={onSignOut} className="h-11 w-full cursor-pointer">
          <LogOut className="size-4" />Not you? Sign out
        </Button>
      </div>
    </div>
  );
}
