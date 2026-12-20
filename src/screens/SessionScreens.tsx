import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Centered } from "../App";
import { errorCode, errorMessage } from "../lib/errors";
import { saveSessionId } from "../lib/session";

type SessionProps = { sessionId: Id<"staffSessions"> };

function SignOutButton({ sessionId }: SessionProps) {
  const end = useMutation(api.sessions.end);
  const { signOut } = useAuthActions();
  return (
    <button type="button" className="btn" onClick={async () => {
      await end({ sessionId }).catch(() => {});
      saveSessionId(null);
      await signOut();
    }}>Sign out</button>
  );
}

const sixDigits = (s: string) => s.replace(/\D/g, "").slice(0, 6);

/** Every session needs a code from the staff member's authenticator app. First time, they enroll. */
export function MfaScreen({ sessionId, enrolled, name }: SessionProps & { enrolled: boolean; name: string }) {
  const begin = useMutation(api.mfa.beginEnrollment);
  const confirm = useMutation(api.mfa.confirmEnrollment);
  const verify = useMutation(api.mfa.verify);
  const [setup, setSetup] = useState<{ otpauthUri: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (enrolled || setup) return;
    begin({ sessionId }).then(setSetup, (e) => setErr(errorMessage(e)));
  }, [enrolled, setup, begin, sessionId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (enrolled) await verify({ sessionId, code });
      else await confirm({ sessionId, code });
    } catch (x) {
      setErr(errorCode(x) === "BAD_CODE" ? "That code didn't match. Wait for the next one and try again." : errorMessage(x));
      setCode("");
    }
    setBusy(false);
  };

  return (
    <Centered title={enrolled ? "Enter your 6-digit code" : "Set up two-step sign-in"}>
      {enrolled ? (
        <p>Hi {name}. Open your authenticator app and enter the current code for Haven.</p>
      ) : (
        <>
          <p>Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password). You'll enter a code from it each time you sign in.</p>
          {setup ? (
            <div className="qr">
              <QRCodeSVG value={setup.otpauthUri} size={180} marginSize={2} title="Authenticator setup code" />
              <details><summary>Can't scan? Enter this key instead</summary><code className="secret">{setup.secret}</code></details>
            </div>
          ) : !err && <p className="muted">Preparing…</p>}
        </>
      )}
      <form onSubmit={submit}>
        <label className="field">Code
          <input value={code} onChange={(e) => setCode(sixDigits(e.target.value))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required autoFocus />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy || code.length !== 6}>{enrolled ? "Verify" : "Finish setup"}</button>
          <SignOutButton sessionId={sessionId} />
        </div>
      </form>
    </Centered>
  );
}

/** A 4-digit PIN unlocks an idle screen and signs controlled-drug witness entries. */
export function SetPinScreen({ sessionId }: SessionProps) {
  const setPin = useMutation(api.sessions.setPin);
  const [pin, setPinValue] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Centered title="Choose a PIN">
      <p>Your PIN unlocks the screen after 10 minutes idle and signs as witness for controlled drugs. Use 4 digits and don't share it.</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        if (pin !== again) { setErr("The two PINs don't match."); return; }
        setBusy(true);
        try { await setPin({ sessionId, pin }); } catch (x) {
          const c = errorCode(x);
          setErr(c === "WEAK_PIN" ? "That PIN is too easy to guess. Avoid repeats and runs like 1234." : c === "BAD_PIN" ? "Use exactly 4 digits." : errorMessage(x));
        }
        setBusy(false);
      }}>
        <label className="field">PIN<input type="password" inputMode="numeric" value={pin} onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))} autoComplete="new-password" required autoFocus /></label>
        <label className="field">PIN again<input type="password" inputMode="numeric" value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, "").slice(0, 4))} autoComplete="new-password" required /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy || pin.length !== 4}>Save PIN</button>
          <SignOutButton sessionId={sessionId} />
        </div>
      </form>
    </Centered>
  );
}

/** Shown after 10 minutes idle. Nothing about residents is on screen. Five wrong PINs end the session. */
export function LockScreen({ sessionId, name }: SessionProps & { name: string }) {
  const unlock = useMutation(api.sessions.unlockWithPin);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Centered title="Screen locked">
      <p>Locked for {name}. Enter your PIN to continue, or sign out so someone else can use this device.</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try {
          const r = await unlock({ sessionId, pin });
          if (!r.ok) setErr(r.signedOut ? "Too many wrong PINs. You've been signed out." : `Wrong PIN. ${r.attemptsLeft} ${r.attemptsLeft === 1 ? "try" : "tries"} left.`);
        } catch (x) { setErr(errorMessage(x)); }
        setPin(""); setBusy(false);
      }}>
        <label className="field">PIN<input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} autoComplete="current-password" required autoFocus /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy || pin.length < 4}>Unlock</button>
          <SignOutButton sessionId={sessionId} />
        </div>
      </form>
    </Centered>
  );
}
