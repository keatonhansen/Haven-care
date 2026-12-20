import { useEffect, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Guard } from "./lib/Guard";
import { errorCode, errorMessage } from "./lib/errors";
import { loadSessionId, saveSessionId, SessionProvider } from "./lib/session";
import { AuthScreen } from "./screens/AuthScreen";
import { LockScreen, MfaScreen, SetPinScreen } from "./screens/SessionScreens";
import { Shell } from "./screens/Shell";

export function App() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <Splash text="Loading…" />;
  if (!isAuthenticated) return <AuthScreen />;
  return <SignedIn />;
}

function SignedIn() {
  const me = useQuery(api.sessions.me);
  if (me === undefined) return <Splash text="Loading…" />;
  if (me === null) return <Splash text="Signing in…" />;
  if (!me.role) return <RedeemInvite />;
  return <StaffSession />;
}

/** One staff session per tab. Resident data stays out of reach until MFA, PIN and the idle rules are satisfied. */
function StaffSession() {
  const start = useMutation(api.sessions.start);
  const [sessionId, setSessionId] = useState<Id<"staffSessions"> | null>(loadSessionId);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (sessionId) return;
    start({ clientInfo: navigator.userAgent }).then((r) => { saveSessionId(r.sessionId); setSessionId(r.sessionId); }, (e) => setErr(errorMessage(e)));
  }, [sessionId, start]);
  if (err) return <Splash text={err} />;
  if (!sessionId) return <Splash text="Starting your session…" />;
  return (
    <Guard resetKey={sessionId} onCode={(c) => { if (c === "NO_SESSION") { saveSessionId(null); setSessionId(null); } }}>
      <SessionGate sessionId={sessionId} restart={() => { saveSessionId(null); setSessionId(null); }} />
    </Guard>
  );
}

function SessionGate({ sessionId, restart }: { sessionId: Id<"staffSessions">; restart: () => void }) {
  const status = useQuery(api.sessions.status, { sessionId });
  const { signOut } = useAuthActions();
  if (!status) return <Splash text="Loading…" />;
  if (status.state === "ended" || status.state === "expired") {
    return (
      <Centered title={status.state === "expired" ? "12-hour limit reached" : "You were signed out"}>
        <p>{status.state === "expired" ? "Sessions last at most 12 hours. Sign in again to keep working." : "Sign in again to keep working."}</p>
        <div className="row">
          <button className="btn primary" onClick={restart}>Start a new session</button>
          <button className="btn" onClick={() => { saveSessionId(null); void signOut(); }}>Sign out</button>
        </div>
      </Centered>
    );
  }
  if (status.state === "needs_mfa") return <MfaScreen sessionId={sessionId} enrolled={status.mfaEnrolled} name={status.user.name} />;
  if (!status.hasPin) return <SetPinScreen sessionId={sessionId} />;
  if (status.state === "locked") return <LockScreen sessionId={sessionId} name={status.user.name} />;
  return (
    <SessionProvider sessionId={sessionId} user={{ ...status.user, role: status.user.role! }}>
      <Shell />
    </SessionProvider>
  );
}

function RedeemInvite() {
  const redeem = useMutation(api.staff.redeemInvite);
  const { signOut } = useAuthActions();
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Centered title="Enter your invite code">
      <p>Your administrator gave you a one-time code. It sets your name, role and community.</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await redeem({ code }); } catch (x) { setErr(errorCode(x) === "BAD_INVITE" ? "That code isn't valid or was already used." : errorMessage(x)); }
        setBusy(false);
      }}>
        <label className="field">Invite code<input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" required autoFocus /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy}>Continue</button>
          <button type="button" className="btn" onClick={() => void signOut()}>Sign out</button>
        </div>
      </form>
    </Centered>
  );
}

export function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="centered">
      <div className="card narrow">
        <div className="brand">Haven</div>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
function Splash({ text }: { text: string }) {
  return <main className="centered"><p className="muted">{text}</p></main>;
}
