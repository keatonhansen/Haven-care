import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage } from "../lib/errors";
import { href } from "../lib/route";
import { useSession } from "../lib/session";
import { roleLabel } from "./Shell";

const fmt = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: "short", timeStyle: "short" });

// ---------------- Audit log ----------------

const ACTIONS = [
  "sign_in", "sign_out", "session_locked", "session_ended", "mfa_enrolled", "mfa_reset", "view", "create", "edit", "print", "reveal",
  "break_glass", "med_order", "med_order_stop", "allergy_override", "med_admin", "prn_follow_up", "audit_export", "permission_change", "staff_invite",
] as const;
const actionLabel = (a: string) => a.replace(/_/g, " ");

type AuditRow = {
  _id: string; at: number; userName: string; userRole: string; action: string; residentId?: Id<"residents">; residentName?: string;
  detail?: string; flagged?: boolean; clientInfo?: string;
};

export function AuditScreen() {
  const { sessionId } = useSession();
  const [action, setAction] = useState("");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userId, setUserId] = useState("");
  const [residentId, setResidentId] = useState("");
  const caps = useQuery(api.staff.myCapabilities, { sessionId });
  const staff = useQuery(api.staff.list, caps?.includes("staff.manage") ? { sessionId } : "skip");
  const residents = useQuery(api.residents.list, { sessionId });
  const filters = {
    userId: (userId || undefined) as Id<"users"> | undefined,
    residentId: (residentId || undefined) as Id<"residents"> | undefined,
    action: (action || undefined) as (typeof ACTIONS)[number] | undefined,
    flaggedOnly: flaggedOnly || undefined,
    from: from ? new Date(`${from}T00:00:00`).getTime() : undefined,
    to: to ? new Date(`${to}T00:00:00`).getTime() + 24 * 3600_000 : undefined,
  };
  const rows = useQuery(api.audit.list, { sessionId, ...filters, limit: 300 });
  const exportCsv = useMutation(api.audit.exportCsv);
  const [msg, setMsg] = useState<string | null>(null);

  const download = async () => {
    setMsg(null);
    try {
      const r = await exportCsv({ sessionId, ...filters });
      const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: r.filename });
      a.click();
      URL.revokeObjectURL(url);
      setMsg(`Exported ${r.rows} rows.${r.truncated ? " That's the 5,000-row limit: narrow the dates for the rest." : ""} The export itself is in the log.`);
    } catch (x) { setMsg(errorMessage(x)); }
  };

  return (
    <section>
      <div className="page-head"><h1>Audit log</h1><button className="btn" onClick={download}>Export CSV</button></div>
      <p className="muted small">Every sign-in, record view, reveal, print, edit and dose. Entries can't be edited or deleted from the app.</p>
      <div className="toolbar">
        <label className="field inline">Action
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All</option>{ACTIONS.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
          </select>
        </label>
        {staff && (
          <label className="field inline">Staff
            <select value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Everyone</option>
              {staff.map((u: { _id: string; name: string }) => <option key={u._id} value={u._id}>{u.name}</option>)}
            </select>
          </label>
        )}
        <label className="field inline">Resident
          <select value={residentId} onChange={(e) => setResidentId(e.target.value)}>
            <option value="">All</option>
            {(residents ?? []).map((r: { _id: string; firstName: string; lastName: string; room: string }) => (
              <option key={r._id} value={r._id}>{r.lastName}, {r.firstName} ({r.room})</option>
            ))}
          </select>
        </label>
        <label className="field inline">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field inline">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> Flagged only</label>
      </div>
      {msg && <p className="notice-text" role="status">{msg}</p>}
      {rows === undefined ? <p className="muted">Loading…</p> : rows.length === 0 ? <p className="muted">No entries match.</p> : (
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Resident</th><th>Detail</th></tr></thead>
            <tbody>
              {rows.map((r: AuditRow) => (
                <tr key={r._id} className={r.flagged ? "flagged" : ""}>
                  <td className="nowrap">{fmt(r.at)}</td>
                  <td>{r.userName}<div className="muted small">{roleLabel(r.userRole)}</div></td>
                  <td>{actionLabel(r.action)}{r.flagged && <span className="tag alert">Flagged</span>}</td>
                  <td>{r.residentId ? r.residentName : ""}</td>
                  <td className="detail">{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length >= 300 && <p className="muted small">Showing the newest 300. Narrow the filters or export for more.</p>}
    </section>
  );
}

// ---------------- Staff and permissions ----------------

const CAPS: { key: string; label: string }[] = [
  { key: "resident.list", label: "See resident list" },
  { key: "resident.open", label: "Open records" },
  { key: "resident.edit", label: "Edit records" },
  { key: "emar.use", label: "Pass meds (eMAR)" },
  { key: "orders.manage", label: "Enter and stop orders" },
  { key: "audit.view", label: "View audit log" },
  { key: "mfa.reset", label: "Reset two-step sign-in" },
  { key: "staff.manage", label: "Manage staff" },
];
const ROLES = ["admin", "nurse", "med_tech", "caregiver", "sales", "corporate"] as const;

type StaffRow = {
  _id: Id<"users">; name: string; role: string; title: string | null; active: boolean; mfaEnrolled: boolean;
  roleDefaults: string[]; overrides: { capability: string; granted: boolean }[];
};

export function StaffScreen() {
  const { sessionId, can, user } = useSession();
  const staff = useQuery(api.staff.list, { sessionId });
  const setOverride = useMutation(api.staff.setOverride);
  const resetMfa = useMutation(api.staff.resetMfa);
  const [err, setErr] = useState<string | null>(null);
  const run = async (p: Promise<unknown>) => { setErr(null); try { await p; } catch (x) { setErr(errorMessage(x)); } };

  return (
    <section>
      <div className="page-head"><h1>Staff and permissions</h1></div>
      <InviteForm />
      {err && <p className="error" role="alert">{err}</p>}
      {staff === undefined ? <p className="muted">Loading…</p> : staff.map((s: StaffRow) => {
        const override = (c: string) => s.overrides.find((o) => o.capability === c);
        return (
          <article key={s._id} className="card staff">
            <header className="mp-head">
              <div>
                <h2>{s.name}</h2>
                <p className="muted">{roleLabel(s.role)}{s.title ? ` · ${s.title}` : ""}{!s.active && " · Inactive"} · Two-step sign-in {s.mfaEnrolled ? "set up" : "not set up"}</p>
              </div>
              {can("mfa.reset") && s.mfaEnrolled && s._id !== user._id && (
                <button className="btn small" onClick={() => { if (confirm(`Reset ${s.name}'s two-step sign-in? They'll set it up again next time they sign in.`)) void run(resetMfa({ sessionId, userId: s._id })); }}>Reset two-step sign-in</button>
              )}
            </header>
            <table className="table caps">
              <thead><tr><th>Permission</th><th>Role default</th><th>For this person</th></tr></thead>
              <tbody>
                {CAPS.map((c) => {
                  const o = override(c.key);
                  const def = s.roleDefaults.includes(c.key);
                  const effective = o ? o.granted : def;
                  return (
                    <tr key={c.key}>
                      <td>{c.label}</td>
                      <td>{def ? "Yes" : "No"}</td>
                      <td>
                        <select
                          aria-label={`${c.label} for ${s.name}`}
                          value={o ? (o.granted ? "grant" : "deny") : "default"}
                          disabled={s._id === user._id}
                          onChange={(e) => void run(setOverride({ sessionId, userId: s._id, capability: c.key, granted: e.target.value === "default" ? null : e.target.value === "grant" }))}
                        >
                          <option value="default">Role default ({def ? "yes" : "no"})</option>
                          <option value="grant">Allow</option>
                          <option value="deny">Block</option>
                        </select>
                        {o && <span className={`tag ${effective ? "" : "alert"}`}>{effective ? "Allowed" : "Blocked"}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </article>
        );
      })}
    </section>
  );
}

function InviteForm() {
  const { sessionId, user } = useSession();
  const createInvite = useMutation(api.staff.createInvite);
  const communities = useQuery(api.staff.communities, { sessionId }) ?? [];
  const [f, setF] = useState({ name: "", role: "caregiver", title: "", communityId: "" });
  const [code, setCode] = useState<{ code: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const roles = user.role === "corporate" ? ROLES : ROLES.filter((r) => r !== "corporate");
  return (
    <details className="card">
      <summary><strong>Invite a staff member</strong></summary>
      <form className="subform" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        try {
          const r = await createInvite({ sessionId, name: f.name, role: f.role, title: f.title || undefined, communityId: (f.communityId || undefined) as Id<"communities"> | undefined });
          setCode({ code: r.code, name: f.name }); setF({ name: "", role: "caregiver", title: "", communityId: "" });
        } catch (x) { setErr(errorMessage(x)); }
      }}>
        <div className="grid3">
          <label className="field">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label className="field">Role
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select>
          </label>
          <label className="field">Title (optional)<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Executive Director" /></label>
          {user.role === "corporate" && f.role !== "corporate" && (
            <label className="field">Community
              <select value={f.communityId} onChange={(e) => setF({ ...f, communityId: e.target.value })} required>
                <option value="">Choose…</option>{communities.map((c: { _id: string; name: string }) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary">Create invite code</button>
      </form>
      {code && (
        <div className="banner" role="status">
          <p>Invite code for {code.name}: <code className="secret">{code.code}</code></p>
          <p className="small">Give it to them in person. It works once, expires in 7 days, and won't be shown again.</p>
        </div>
      )}
    </details>
  );
}

// ---------------- Alerts ----------------

type Note = { _id: Id<"notifications">; kind: string; text: string; residentId?: Id<"residents">; at: number; readAt?: number };

export function NotificationsScreen() {
  const { sessionId } = useSession();
  const notes = useQuery(api.staff.myNotifications, { sessionId });
  const markRead = useMutation(api.staff.markNotificationRead);
  return (
    <section>
      <h1>Alerts</h1>
      {notes === undefined ? <p className="muted">Loading…</p> : notes.length === 0 ? <p className="muted">No alerts.</p> : (
        <ul className="plain">
          {notes.map((n: Note) => (
            <li key={n._id} className={`card note ${n.readAt ? "read" : "unread"}`}>
              <div className="grow">
                <div className="muted small">{fmt(n.at)}{n.kind === "break_glass" && " · Emergency access"}</div>
                <p>{n.text}</p>
                {n.kind === "break_glass" && n.residentId && <a href={href("audit")}>Review in the audit log</a>}
              </div>
              {!n.readAt && <button className="btn small" onClick={() => void markRead({ sessionId, id: n._id })}>Mark read</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
