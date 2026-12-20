import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { Lock } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { idlePlan, WARNING_SECONDS } from "@/convex/autoLockLogic.ts";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useSignOut } from "@/hooks/use-sign-out.ts";
import { useSharedDevice } from "@/lib/shared-device.ts";
import { useIdlePhase } from "./use-idle-phase.ts";
import LockScreen from "./lock-screen.tsx";

// Kept on the device so refreshing the page doesn't skip the lock screen
const LOCKED_KEY = "haven-device:locked";
const lockListeners = new Set<() => void>();

function readLocked(): boolean {
  try {
    return localStorage.getItem(LOCKED_KEY) === "1";
  } catch {
    return false;
  }
}

function setLocked(locked: boolean) {
  try {
    if (locked) localStorage.setItem(LOCKED_KEY, "1");
    else localStorage.removeItem(LOCKED_KEY);
  } catch {
    // Storage blocked: the lock still holds for this tab
  }
  lockListeners.forEach((l) => l());
}

function useLocked(): boolean {
  return useSyncExternalStore(
    (l) => {
      lockListeners.add(l);
      const onStorage = (e: StorageEvent) => e.key === LOCKED_KEY && l();
      window.addEventListener("storage", onStorage);
      return () => {
        lockListeners.delete(l);
        window.removeEventListener("storage", onStorage);
      };
    },
    readLocked,
    () => false,
  );
}

/**
 * Idle protection. With a PIN, a shared station locks after 10 minutes and the same person
 * unlocks with their PIN. Without one, it signs out at the community's time with a countdown.
 */
export default function AutoLock() {
  const { me, homeId } = useHomeCommunity();
  const rule = useQuery(api.autoLock.mine, me?.role ? { locationId: homeId } : "skip");
  const pin = useQuery(api.security.pinStatus, me?.role ? {} : "skip");
  const [shared] = useSharedDevice();
  const locked = useLocked();
  const plan = rule && pin ? idlePlan(rule, shared, pin.hasPin) : null;
  const { phase, stillHere } = useIdlePhase(plan?.minutes ?? null);
  const baseSignOut = useSignOut();
  const signingOut = useRef(false);

  const signOut = async () => {
    setLocked(false);
    await baseSignOut();
  };

  useEffect(() => {
    if (phase.phase !== "expired" || !plan) return;
    if (plan.mode === "lock") {
      setLocked(true);
      return;
    }
    if (signingOut.current) return;
    signingOut.current = true;
    signOut().catch(() => {
      signingOut.current = false;
    });
    // signOut is rebuilt each render; the phase change is what should trigger this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, plan?.mode]);

  if (locked && pin?.hasPin) {
    return (
      <LockScreen
        name={me?.name}
        lockedOut={pin.lockedOut}
        onUnlock={() => {
          setLocked(false);
          stillHere();
        }}
        onSignOut={() => void signOut()}
      />
    );
  }

  // The lock screen needs no countdown: unlocking is quick, and nothing is lost
  const open = plan?.mode === "sign_out" && phase.phase !== "active";
  const secondsLeft = phase.phase === "warning" ? phase.secondsLeft : 0;
  const total = plan ? Math.min(WARNING_SECONDS, (plan.minutes * 60) / 2) : WARNING_SECONDS;

  return (
    <AlertDialog open={open}>
      <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <div className="mx-auto sm:mx-0 size-11 rounded-full bg-primary/10 flex items-center justify-center">
            <Lock className="size-5 text-primary" />
          </div>
          <AlertDialogTitle>{phase.phase === "expired" ? "Signing out…" : "Still there?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {phase.phase === "expired"
              ? "This device was idle, so you're being signed out to keep resident information private."
              : `${me?.name ? `${me.name.split(" ")[0]}, this` : "This"} device has been idle. You'll be signed out in ${secondsLeft} second${secondsLeft === 1 ? "" : "s"} to keep resident information private. Set a PIN in My Profile to lock instead.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {phase.phase === "warning" && (
          <Progress value={(secondsLeft / total) * 100} aria-label={`${secondsLeft} seconds left`} />
        )}
        {phase.phase === "warning" && (
          <AlertDialogFooter>
            <Button variant="ghost" className="cursor-pointer" onClick={() => void signOut()}>Sign out now</Button>
            <Button className="cursor-pointer" autoFocus onClick={stillHere}>I'm still here</Button>
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
