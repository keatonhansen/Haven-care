import { useState } from "react";
import { useSignInWithUsernamePassword, useSignUpWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { api } from "../../convex/_generated/api";
import { Centered } from "../App";

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "That username and password don't match.",
  USER_NOT_FOUND: "That username and password don't match.",
  RATE_LIMITED: "Too many attempts. Wait a minute and try again.",
  PASSWORD_TOO_SHORT: "Use a longer password.",
  PASSWORD_TOO_COMMON: "That password is too common. Pick another.",
  USERNAME_TAKEN: "That username is taken.",
  USERNAME_HAS_INVALID_CHARACTERS: "Usernames can use letters, numbers, dots, dashes and underscores.",
};

export function AuthScreen() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const { signIn, pending: p1 } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: p2 } = useSignUpWithUsernamePassword(api.auth);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const pending = p1 || p2;
  return (
    <Centered title={mode === "in" ? "Sign in" : "Create your account"}>
      {mode === "up" && <p>You'll need the invite code your administrator gave you on the next screen.</p>}
      <form onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        const r = mode === "in" ? await signIn({ username, password }) : await signUp({ username, password });
        if (r.status !== "complete") setErr(MESSAGES[r.userError.error] ?? "Couldn't sign in. Try again.");
      }}>
        <label className="field">Username
          <input id="username" name="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required disabled={pending} autoFocus />
        </label>
        <label className="field">Password
          <input id="password" name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "in" ? "current-password" : "new-password"} required disabled={pending} />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary wide" disabled={pending}>{mode === "in" ? "Sign in" : "Create account"}</button>
      </form>
      <p className="muted small">
        {mode === "in" ? "New staff member? " : "Already have an account? "}
        <button className="link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setErr(null); }}>{mode === "in" ? "Create your account" : "Sign in"}</button>
      </p>
    </Centered>
  );
}
