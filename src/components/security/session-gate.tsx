import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Lock, LogOut, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { HEARTBEAT_MS, IDLE_LOCK_MS } from "@/convex/sessionLogic.ts";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import NameAvatar from "@/components/name-avatar.tsx";
import QrImage from "@/pages/assets/_components/qr-image.tsx";
import { useHomeCommunity } from "@/hooks/use-home-community.ts";
import { useSignOut } from "@/hooks/use-sign-out.ts";
import { useStaffSession, writeStaffSession, type StaffSessionId } from "@/lib/staff-session.ts";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;

function message(err: unknown, fallback: string) {
  return err instanceof ConvexError ? (err.data as { message?: string }).message ?? fallback : fallback;
}

/**
 * Security milestone gate for every staff login:
 *  - authenticator-app code (MFA) before anything else, with first-time setup by QR code
 *  - a 4-digit unlock PIN, required once
 *  - lock after 10 minutes idle; only the same person's PIN unlocks
 *  - full sign-out 12 hours after sign-in, whatever the activity
 * Replaces the per-community AutoLock. The server enforces all of it; this screen just shows the way through.
 */
export default function SessionGate() {
  const { me } = useHomeCommunity();
  const isStaff = !!me?.role;
  const sessionId = useStaffSession();
  const start = useMutation(api.staffSessions.start);
  const lock = useMutation(api.staffSessions.lock);
  const heartbeat = useMutation(api.staffSessions.heartbeat);
  const status = useQuery(api.staffSessions.status, isStaff && sessionId ? { sessionId } : "skip");
  const baseSignOut = useSignOut();
  const starting = useRef(false);
  const leaving = useRef(false);

  const signOut = async (reason: "sign_out" | "expired" = "sign_out") => {
    if (leaving.current) return;
    leaving.current = true;
    await baseSignOut(reason).finally(() => {
      leaving.current = false;
    });
  };

  // One session per browser: start it after sign-in, or again if the old one ended
  useEffect(() => {
    if (!isStaff || starting.current) return;
    if (sessionId && status?.state !== "ended") return;
    if (sessionId && status === undefined) return;
    starting.current = true;
    start({ userAgent: navigator.userAgent })
      .then((r) => writeStaffSession(r.sessionId))
      .catch(() => undefined)
      .finally(() => {
        starting.current = false;
      });
  }, [isStaff, sessionId, status, start]);

  // 12 hours after sign-in: sign out, even mid-task
  useEffect(() => {
    if (!status || status.state === "ended" || !status.expiresAt) return;
    const ms = status.expiresAt - Date.now();
    if (ms <= 0 || status.state === "expired") {
      void signOut("expired");
      return;
    }
    const timer = window.setTimeout(() => void signOut("expired"), Math.min(ms, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.expiresAt, status?.state]);

  // Idle timer and throttled heartbeat while the screen is unlocked
  const active = status?.state === "active";
  useEffect(() => {
    if (!active || !sessionId) return;
    let last = Date.now();
    let lastBeat = Date.now();
    const onActivity = () => {
      last = Date.now();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const tick = window.setInterval(() => {
      const now = Date.now();
      if (now - last >= IDLE_LOCK_MS) {
        void lock({ sessionId }).catch(() => undefined);
      } else if (last > lastBeat && now - lastBeat >= HEARTBEAT_MS) {
        lastBeat = now;
        void heartbeat({ sessionId }).catch(() => undefined);
      }
    }, 15_000);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(tick);
    };
  }, [active, sessionId, lock, heartbeat]);

  // New sign-ins get no role until an administrator assigns one: show nothing of the app until then
  if (me && !me.role) return <NoRoleScreen name={me.name} onSignOut={() => void signOut()} />;
  if (!isStaff) return null;
  if (!sessionId || !status || status.state === "ended" || status.state === "expired") {
    return <Cover><Spinner className="mx-auto" /></Cover>;
  }
  if (status.state === "needs_mfa") {
    return <MfaScreen sessionId={sessionId} enrolled={status.mfaEnrolled} name={me?.name} onSignOut={() => void signOut()} />;
  }
  if (status.state === "locked") {
    return status.hasPin
      ? <PinUnlock sessionId={sessionId} name={me?.name} onSignOut={() => void signOut()} />
      : <Cover><LockedNoPin onSignOut={() => void signOut()} /></Cover>;
  }
  if (!status.hasPin) return <SetPinScreen sessionId={sessionId} name={me?.name} />;
  return null;
}

/** Full-screen cover: nothing behind it is readable while the session isn't active. */
function NoRoleScreen({ name, onSignOut }: { name?: string; onSignOut: () => void }) {
  return (
    <Cover label="Waiting for access">
      <ShieldCheck className="size-10 mx-auto text-primary" aria-hidden />
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">Your account is waiting for access</h1>
        <p className="text-sm text-muted-foreground">
          {name ? `${name}, you` : "You"} are signed in, but an administrator has not given you a role yet.
          Ask your administrator to set your role on the Staff page. The app opens here as soon as they do.
        </p>
        <p className="text-sm text-muted-foreground">
          Family member? <a href="/family-portal" className="underline underline-offset-2 text-foreground">Open the family portal</a>.
        </p>
      </div>
      <Button onClick={onSignOut} className="h-11 w-full cursor-pointer"><LogOut className="size-4" />Sign out</Button>
    </Cover>
  );
}

function Cover({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={label ?? "Security check"} className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-xl px-4">
      <div className="w-full max-w-xs space-y-6 text-center">{children}</div>
    </div>
  );
}

function CodeBoxes({ length, value, onChange, onComplete, disabled, label }: {
  length: number; value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled: boolean; label: string;
}) {
  return (
    <InputOTP maxLength={length} value={value} onChange={(v) => onChange(v.replace(/\D/g, ""))} onComplete={onComplete}
      disabled={disabled} autoFocus inputMode="numeric" pattern="[0-9]*" aria-label={label}>
      <InputOTPGroup>
        {Array.from({ length }, (_, i) => <InputOTPSlot key={i} index={i} className="size-11 text-lg" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

function MfaScreen({ sessionId, enrolled, name, onSignOut }: { sessionId: StaffSessionId; enrolled: boolean; name?: string; onSignOut: () => void }) {
  const begin = useMutation(api.mfa.beginEnrollment);
  const confirm = useMutation(api.mfa.confirmEnrollment);
  const verify = useMutation(api.mfa.verify);
  const [setup, setSetup] = useState<{ otpauthUri: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (enrolled || setup) return;
    begin({ sessionId }).then(setSetup).catch((e) => setNote(message(e, "Couldn't start authenticator setup.")));
  }, [enrolled, setup, begin, sessionId]);

  const submit = async (value: string) => {
    setBusy(true);
    setNote(null);
    try {
      const res = enrolled ? await verify({ sessionId, code: value }) : await confirm({ sessionId, code: value });
      if (res.ok) return;
      setCode("");
      if (res.signedOut) onSignOut();
      else setNote(`That code didn't work. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "try" : "tries"} left.`);
    } catch (e) {
      setCode("");
      setNote(message(e, "Couldn't check the code. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Cover label="Authenticator code">
      <ShieldCheck className="mx-auto size-10 text-primary" />
      <div>
        <h2 className="font-serif text-xl font-semibold">{enrolled ? "Enter your authenticator code" : "Set up your authenticator app"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {enrolled
            ? `${name ? `${name.split(" ")[0]}, open` : "Open"} your authenticator app and type the 6-digit code for Haven.`
            : "Every staff sign-in needs a code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). Scan this, then enter the code it shows."}
        </p>
      </div>
      {!enrolled && (setup ? (
        <div className="space-y-2">
          <QrImage value={setup.otpauthUri} size={168} className="mx-auto rounded" />
          <p className="text-xs text-muted-foreground break-all">Can't scan? Enter this key: <span className="font-mono">{setup.secret}</span></p>
        </div>
      ) : <Spinner className="mx-auto" />)}
      <div className="flex flex-col items-center gap-3">
        <CodeBoxes length={6} value={code} onChange={setCode} onComplete={(v) => void submit(v)} disabled={busy || (!enrolled && !setup)} label="Authenticator code" />
        <p className="min-h-5 text-sm text-amber-800" role="status">{busy ? <Spinner className="mx-auto" /> : note}</p>
      </div>
      <p className="text-xs text-muted-foreground">Lost your phone? An administrator can reset your authenticator.</p>
      <Button variant="ghost" onClick={onSignOut} className="h-11 w-full cursor-pointer"><LogOut className="size-4" />Sign out</Button>
    </Cover>
  );
}

function SetPinScreen({ sessionId, name }: { sessionId: StaffSessionId; name?: string }) {
  const setPin = useMutation(api.security.setPin);
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPinValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const onComplete = async (value: string) => {
    if (!first) {
      setFirst(value);
      setPinValue("");
      return;
    }
    if (value !== first) {
      setFirst(null);
      setPinValue("");
      setNote("Those didn't match. Start again.");
      return;
    }
    setBusy(true);
    try {
      await setPin({ pin: value, sessionId });
    } catch (e) {
      setFirst(null);
      setPinValue("");
      setNote(message(e, "Couldn't save the PIN."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Cover label="Choose an unlock PIN">
      <NameAvatar name={name} className="mx-auto size-16 text-lg" />
      <div>
        <h2 className="font-serif text-xl font-semibold">{first ? "Enter it again" : "Choose a 4-digit unlock PIN"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">The screen locks after 10 minutes without use. Your PIN gets you back in without a full sign-in. Only your PIN unlocks your screen.</p>
      </div>
      <div className="flex flex-col items-center gap-3">
        <CodeBoxes length={4} value={pin} onChange={setPinValue} onComplete={(v) => void onComplete(v)} disabled={busy} label="Unlock PIN" />
        <p className="min-h-5 text-sm text-amber-800" role="status">{busy ? <Spinner className="mx-auto" /> : note}</p>
      </div>
    </Cover>
  );
}

function PinUnlock({ sessionId, name, onSignOut }: { sessionId: StaffSessionId; name?: string; onSignOut: () => void }) {
  const unlock = useMutation(api.staffSessions.unlockWithPin);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const tryPin = async (value: string) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await unlock({ sessionId, pin: value });
      if (res.ok) return;
      setPin("");
      if (res.signedOut) onSignOut();
      else setNote(`Wrong PIN. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "try" : "tries"} left.`);
    } catch (e) {
      setPin("");
      setNote(message(e, "Couldn't check your PIN. Check the connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Cover label="Screen locked">
      <div className="relative mx-auto w-fit">
        <NameAvatar name={name} className="size-16 text-lg" />
        <span className="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground ring-4 ring-background">
          <Lock className="size-3.5" />
        </span>
      </div>
      <div>
        <h2 className="font-serif text-xl font-semibold">Screen locked</h2>
        <p className="mt-1 text-sm text-muted-foreground">{name ? `${name.split(" ")[0]}, enter` : "Enter"} your 4-digit PIN to pick up where you left off.</p>
      </div>
      <div className="flex flex-col items-center gap-3">
        <CodeBoxes length={4} value={pin} onChange={setPin} onComplete={(v) => void tryPin(v)} disabled={busy} label="PIN" />
        <p className="min-h-5 text-sm text-amber-800" role="status">{busy ? <Spinner className="mx-auto" /> : note}</p>
      </div>
      <Button variant="ghost" onClick={onSignOut} className="h-11 w-full cursor-pointer"><LogOut className="size-4" />Not you? Sign out</Button>
    </Cover>
  );
}

function LockedNoPin({ onSignOut }: { onSignOut: () => void }) {
  return (
    <>
      <Lock className="mx-auto size-10 text-primary" />
      <h2 className="font-serif text-xl font-semibold">Screen locked</h2>
      <p className="text-sm text-muted-foreground">There's no unlock PIN on this account, so sign in again.</p>
      <Button onClick={onSignOut} className="h-11 w-full cursor-pointer"><LogOut className="size-4" />Sign out</Button>
    </>
  );
}
