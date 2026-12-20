import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorCode, errorMessage } from "../lib/errors";
import { go, href } from "../lib/route";
import { useSession } from "../lib/session";

type Status = "active" | "hospital" | "discharged";
const STATUS_LABEL: Record<Status, string> = { active: "Active", hospital: "In hospital", discharged: "Discharged" };

// ---------------- List ----------------

export function ResidentsScreen() {
  const { sessionId, can } = useSession();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("active");
  const rows = useQuery(api.residents.list, { sessionId, search, status: status || undefined });
  const [breakFor, setBreakFor] = useState<{ id: Id<"residents">; name: string } | null>(null);

  return (
    <section>
      <div className="page-head">
        <h1>Residents</h1>
        {can("resident.edit") && <a className="btn primary" href={href("residents", "new")}>Add resident</a>}
      </div>
      <div className="toolbar">
        <label className="field inline">Search<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or room" /></label>
        <label className="field inline">Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option><option value="hospital">In hospital</option><option value="discharged">Discharged</option><option value="">All</option>
          </select>
        </label>
      </div>
      {rows === undefined ? <p className="muted">Loading…</p> : rows.length === 0 ? <p className="muted">No residents match.</p> : (
        <ul className="resident-list">
          {rows.map((r: ResidentRow) => (
            <li key={r._id} className="card resident-row">
              <Avatar name={`${r.firstName} ${r.lastName}`} url={r.photoUrl} />
              <div className="grow">
                <div className="name">{r.lastName}, {r.preferredName ?? r.firstName}{r.preferredName && <span className="muted"> ({r.firstName})</span>}</div>
                <div className="muted">Room {r.room} · {STATUS_LABEL[r.status as Status]}</div>
              </div>
              {r.canOpen
                ? <a className="btn" href={href("residents", r._id)}>Open record</a>
                : <button className="btn" onClick={() => setBreakFor({ id: r._id, name: `${r.firstName} ${r.lastName}` })}>Emergency access</button>}
            </li>
          ))}
        </ul>
      )}
      {breakFor && <BreakGlass residentId={breakFor.id} name={breakFor.name} onClose={() => setBreakFor(null)} onDone={() => go("residents", breakFor.id)} />}
    </section>
  );
}
type ResidentRow = { _id: Id<"residents">; firstName: string; lastName: string; preferredName: string | null; room: string; status: string; photoUrl: string | null; canOpen: boolean };

function Avatar({ name, url }: { name: string; url: string | null | undefined }) {
  if (url) return <img className="avatar" src={url} alt="" />;
  const initials = name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

/** Emergency access to a record outside your normal permissions: reason required, 1 hour, leadership alerted. */
function BreakGlass({ residentId, name, onClose, onDone }: { residentId: Id<"residents">; name: string; onClose: () => void; onDone: () => void }) {
  const { sessionId } = useSession();
  const breakGlass = useMutation(api.residents.breakGlass);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="bg-title">
      <form className="card modal" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await breakGlass({ sessionId, residentId, reason }); onDone(); }
        catch (x) { if (errorCode(x) === "NOT_NEEDED") onDone(); else setErr(errorMessage(x)); }
        setBusy(false);
      }}>
        <h2 id="bg-title">Emergency access to {name}</h2>
        <p>Use this only when a resident's safety depends on it. Access lasts 1 hour, is logged, and the Executive Director is alerted with your reason.</p>
        <label className="field">Reason (at least 15 characters)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} required autoFocus />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn danger" disabled={busy || reason.trim().length < 15}>Open with emergency access</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

// ---------------- Record ----------------

type MaskedField = "ssn" | "dateOfBirth" | "diagnoses";

export function ResidentRecord({ residentId }: { residentId: Id<"residents"> }) {
  const { sessionId } = useSession();
  const open = useMutation(api.residents.open);
  const [opened, setOpened] = useState(false);
  const [needsBreakGlass, setNeedsBreakGlass] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // Opening is the logged "view". The record query refuses until it has run this session.
    open({ sessionId, residentId }).then(() => setOpened(true), (e) => {
      if (errorCode(e) === "NEEDS_BREAK_GLASS") setNeedsBreakGlass(true); else setErr(errorMessage(e));
    });
  }, [open, sessionId, residentId]);

  if (err) return <div className="card notice" role="alert"><p>{err}</p><a href={href("residents")}>Back to residents</a></div>;
  if (needsBreakGlass) {
    return <BreakGlass residentId={residentId} name="this resident" onClose={() => go("residents")} onDone={() => { setNeedsBreakGlass(false); open({ sessionId, residentId }).then(() => setOpened(true), (e) => setErr(errorMessage(e))); }} />;
  }
  if (!opened) return <p className="muted">Opening record…</p>;
  return <OpenRecord residentId={residentId} />;
}

function OpenRecord({ residentId }: { residentId: Id<"residents"> }) {
  const { sessionId, can } = useSession();
  const data = useQuery(api.residents.get, { sessionId, residentId });
  const reveal = useMutation(api.residents.reveal);
  const open = useMutation(api.residents.open);
  const [shown, setShown] = useState<Partial<Record<MaskedField, string>>>({});
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  if (data === undefined) return <p className="muted">Loading…</p>;
  const r = data.resident;
  const show = async (field: MaskedField) => {
    const { value } = await reveal({ sessionId, residentId, field });
    setShown((s) => ({ ...s, [field]: Array.isArray(value) ? (value.length ? value.join("; ") : "None recorded") : value ?? "Not recorded" }));
  };
  const print = async () => {
    await open({ sessionId, residentId, purpose: "print", section: "face sheet" });
    window.print();
  };
  const minsLeft = data.breakGlassExpiresAt ? Math.max(0, Math.ceil((data.breakGlassExpiresAt - now) / 60_000)) : null;

  if (editing) return <ResidentForm initial={r} residentId={residentId} onDone={() => { setEditing(false); setShown({}); }} />;

  return (
    <section className="record">
      <p className="no-print"><a href={href("residents")}>← Residents</a></p>
      {data.access === "break_glass" && (
        <div className="banner alert" role="status">Emergency access. Every action is logged and leadership has been alerted.{minsLeft !== null && ` Ends in ${minsLeft} min.`}</div>
      )}
      <div className="page-head">
        <div className="title-block">
          <Avatar name={`${r.firstName} ${r.lastName}`} url={r.photoUrl} />
          <div>
            <h1>{r.lastName}, {r.firstName}{r.preferredName && <span className="muted"> “{r.preferredName}”</span>}</h1>
            <p className="muted">Room {r.room} · {STATUS_LABEL[r.status as Status]}</p>
          </div>
        </div>
        <div className="row no-print">
          {data.canEdit && <button className="btn" onClick={() => setEditing(true)}>Edit</button>}
          <a className="btn" href={href("mar", residentId, new Date().toISOString().slice(0, 7))}>Monthly MAR</a>
          <button className="btn" onClick={print}>Print face sheet</button>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>Safety</h2>
          <dl>
            <dt>Code status</dt><dd className={r.codeStatus === "dnr" ? "strong" : ""}>{r.codeStatus === "dnr" ? "DNR" : "Full code"}</dd>
            <dt>Allergies</dt>
            <dd>{r.nkda ? "NKDA (no known drug allergies)" : r.allergies.length ? <span className="allergy">{r.allergies.join(", ")}</span> : <span className="warn-text">Not recorded</span>}</dd>
            <dt>Physician</dt><dd>{r.physician ?? "Not recorded"}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Protected details</h2>
          <p className="muted small no-print">Hidden by default. Each reveal is logged.</p>
          <dl>
            {([["dateOfBirth", "Date of birth", r.dateOfBirth], ["ssn", "SSN", r.ssn ?? "Not recorded"], ["diagnoses", "Diagnoses", r.diagnoses]] as const).map(([f, label, masked]) => (
              <div key={f} className="dl-row">
                <dt>{label}</dt>
                <dd>{shown[f] ?? <><span className="masked">{masked}</span> <button className="btn small no-print" onClick={() => void show(f)}>Reveal</button></>}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="card">
          <h2>Emergency contacts</h2>
          {r.emergencyContacts.length ? (
            <ul className="plain">{r.emergencyContacts.map((c: Contact, i: number) => <li key={i}><strong>{c.name}</strong> ({c.relation}) <a href={`tel:${c.phone}`}>{c.phone}</a></li>)}</ul>
          ) : <p className="muted">None recorded.</p>}
        </div>
      </div>

      <OrdersPanel residentId={residentId} allergies={r.allergies} canManage={can("orders.manage") && data.access === "normal"} />
    </section>
  );
}
type Contact = { name: string; relation: string; phone: string };

// ---------------- Create / edit ----------------

type FormState = {
  firstName: string; lastName: string; preferredName: string; room: string; status: Status;
  dateOfBirth: string; ssn: string; clearSsn: boolean; diagnoses: string; allergies: string; nkda: boolean;
  codeStatus: "full_code" | "dnr"; physician: string; photoUrl: string; emergencyContacts: Contact[];
};

export function NewResidentScreen() {
  return <ResidentForm onDone={(id) => go("residents", id ?? "")} />;
}

/** Create when there's no residentId. When editing, protected fields left blank keep their saved value. */
function ResidentForm({ initial, residentId, onDone }: { initial?: any; residentId?: Id<"residents">; onDone: (id?: Id<"residents">) => void }) {
  const { sessionId } = useSession();
  const create = useMutation(api.residents.create);
  const update = useMutation(api.residents.update);
  const communities = useQuery(api.staff.communities, { sessionId }) ?? [];
  const [communityId, setCommunityId] = useState<string>("");
  const editing = !!residentId;
  const [f, setF] = useState<FormState>({
    firstName: initial?.firstName ?? "", lastName: initial?.lastName ?? "", preferredName: initial?.preferredName ?? "",
    room: initial?.room ?? "", status: initial?.status ?? "active", dateOfBirth: "", ssn: "", clearSsn: false,
    diagnoses: "", allergies: (initial?.allergies ?? []).join(", "), nkda: initial?.nkda ?? false,
    codeStatus: initial?.codeStatus ?? "full_code", physician: initial?.physician ?? "", photoUrl: initial?.photoUrl ?? "",
    emergencyContacts: initial?.emergencyContacts ?? [{ name: "", relation: "", phone: "" }],
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const list = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const base = {
      firstName: f.firstName, lastName: f.lastName, preferredName: f.preferredName || undefined, room: f.room, status: f.status,
      allergies: f.nkda ? [] : list(f.allergies), nkda: f.nkda, codeStatus: f.codeStatus,
      physician: f.physician || undefined, photoUrl: f.photoUrl || undefined,
      emergencyContacts: f.emergencyContacts.filter((c) => c.name.trim()),
    };
    try {
      if (editing) {
        await update({
          sessionId, residentId,
          data: {
            ...base,
            dateOfBirth: f.dateOfBirth || undefined,
            diagnoses: f.diagnoses.trim() ? list(f.diagnoses) : undefined,
            ssn: f.clearSsn ? "" : f.ssn || undefined,
          },
        });
        onDone(residentId);
      } else {
        const id = await create({
          sessionId, communityId: (communityId || undefined) as Id<"communities"> | undefined,
          data: { ...base, dateOfBirth: f.dateOfBirth, ssn: f.ssn || undefined, diagnoses: list(f.diagnoses) },
        });
        onDone(id);
      }
    } catch (x) { setErr(errorMessage(x)); }
    setBusy(false);
  };

  return (
    <section>
      <h1>{editing ? "Edit resident" : "Add resident"}</h1>
      <form className="card form" onSubmit={submit}>
        {!editing && communities.length > 1 && (
          <label className="field">Community
            <select value={communityId} onChange={(e) => setCommunityId(e.target.value)} required>
              <option value="">Choose…</option>
              {communities.map((c: { _id: string; name: string }) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <div className="grid3">
          <label className="field">First name<input value={f.firstName} onChange={(e) => set("firstName", e.target.value)} required /></label>
          <label className="field">Last name<input value={f.lastName} onChange={(e) => set("lastName", e.target.value)} required /></label>
          <label className="field">Preferred name<input value={f.preferredName} onChange={(e) => set("preferredName", e.target.value)} /></label>
          <label className="field">Room<input value={f.room} onChange={(e) => set("room", e.target.value)} required /></label>
          <label className="field">Status
            <select value={f.status} onChange={(e) => set("status", e.target.value as Status)}>
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="field">Code status
            <select value={f.codeStatus} onChange={(e) => set("codeStatus", e.target.value as FormState["codeStatus"])}>
              <option value="full_code">Full code</option><option value="dnr">DNR</option>
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Allergies</legend>
          <label className="check"><input type="checkbox" checked={f.nkda} onChange={(e) => set("nkda", e.target.checked)} /> NKDA (no known drug allergies)</label>
          {!f.nkda && <label className="field">Allergies, separated by commas<input value={f.allergies} onChange={(e) => set("allergies", e.target.value)} placeholder="e.g. Penicillin, Sulfa" /></label>}
        </fieldset>

        <fieldset>
          <legend>Protected details</legend>
          {editing && <p className="muted small">Leave these blank to keep what's saved. They stay hidden on the record until someone reveals them.</p>}
          <div className="grid3">
            <label className="field">Date of birth<input type="date" value={f.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} required={!editing} /></label>
            <label className="field">SSN<input value={f.ssn} onChange={(e) => set("ssn", e.target.value)} placeholder={editing ? "Unchanged" : "123-45-6789"} pattern="\d{3}-\d{2}-\d{4}" disabled={f.clearSsn} autoComplete="off" /></label>
            {editing && <label className="check"><input type="checkbox" checked={f.clearSsn} onChange={(e) => set("clearSsn", e.target.checked)} /> Remove SSN</label>}
          </div>
          <label className="field">Diagnoses, separated by commas<input value={f.diagnoses} onChange={(e) => set("diagnoses", e.target.value)} placeholder={editing ? "Unchanged" : ""} /></label>
        </fieldset>

        <div className="grid3">
          <label className="field">Physician<input value={f.physician} onChange={(e) => set("physician", e.target.value)} /></label>
          <label className="field">Photo URL<input type="url" value={f.photoUrl} onChange={(e) => set("photoUrl", e.target.value)} /></label>
        </div>

        <fieldset>
          <legend>Emergency contacts</legend>
          {f.emergencyContacts.map((c, i) => (
            <div key={i} className="grid3">
              {(["name", "relation", "phone"] as const).map((k) => (
                <label key={k} className="field">{k[0].toUpperCase() + k.slice(1)}
                  <input value={c[k]} type={k === "phone" ? "tel" : "text"} onChange={(e) => set("emergencyContacts", f.emergencyContacts.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                </label>
              ))}
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => set("emergencyContacts", [...f.emergencyContacts, { name: "", relation: "", phone: "" }])}>Add contact</button>
        </fieldset>

        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy}>{editing ? "Save changes" : "Add resident"}</button>
          <button type="button" className="btn" onClick={() => (editing ? onDone(residentId) : go("residents"))}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

// ---------------- Orders ----------------

type Order = {
  _id: Id<"medOrders">; drug: string; strength: string; dose: string; route: string; prn: boolean; times: string[];
  prnIndication?: string; startDate: string; stopDate?: string; prescriber: string; instructions?: string; controlled: boolean;
  stoppedAt?: number; allergyOverrideReason?: string;
};

function OrdersPanel({ residentId, allergies, canManage }: { residentId: Id<"residents">; allergies: string[]; canManage: boolean }) {
  const { sessionId } = useSession();
  const orders = useQuery(api.meds.listOrders, { sessionId, residentId });
  const stop = useMutation(api.meds.stopOrder);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="card">
      <div className="page-head"><h2>Medication orders</h2>{canManage && !adding && <button className="btn no-print" onClick={() => setAdding(true)}>New order</button>}</div>
      {adding && <OrderForm residentId={residentId} allergies={allergies} onDone={() => setAdding(false)} />}
      {err && <p className="error" role="alert">{err}</p>}
      {orders === undefined ? <p className="muted">Loading…</p> : orders.length === 0 ? <p className="muted">No orders.</p> : (
        <table className="table">
          <thead><tr><th>Medication</th><th>When</th><th>Dates</th><th>Prescriber</th><th className="no-print"></th></tr></thead>
          <tbody>
            {orders.map((o: Order) => (
              <tr key={o._id} className={o.stoppedAt ? "stopped" : ""}>
                <td>
                  <strong>{o.drug} {o.strength}</strong> {o.dose} {o.route}
                  {o.controlled && <span className="tag">Controlled</span>}
                  {o.allergyOverrideReason && <span className="tag alert" title={o.allergyOverrideReason}>Allergy override</span>}
                  {o.instructions && <div className="muted small">{o.instructions}</div>}
                </td>
                <td>{o.prn ? <>PRN: {o.prnIndication}</> : o.times.join(", ")}</td>
                <td>{o.startDate}{o.stopDate ? ` to ${o.stopDate}` : ""}{o.stoppedAt && <div className="muted small">Stopped</div>}</td>
                <td>{o.prescriber}</td>
                <td className="no-print">{canManage && !o.stoppedAt && (
                  <button className="btn small" onClick={async () => {
                    if (!confirm(`Stop ${o.drug} ${o.strength}? Doses from now on won't be due.`)) return;
                    setErr(null);
                    try { await stop({ sessionId, orderId: o._id }); } catch (x) { setErr(errorMessage(x)); }
                  }}>Stop</button>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function OrderForm({ residentId, allergies, onDone }: { residentId: Id<"residents">; allergies: string[]; onDone: () => void }) {
  const { sessionId, user } = useSession();
  const create = useMutation(api.meds.createOrder);
  const today = new Date().toLocaleDateString("en-CA");
  const [o, setO] = useState({ drug: "", strength: "", dose: "", route: "PO", prn: false, times: "08:00", prnIndication: "", startDate: today, stopDate: "", prescriber: "", instructions: "", controlled: false });
  const [allergyWarning, setAllergyWarning] = useState<string | null>(null);
  const [override, setOverride] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof o, v: string | boolean) => setO((s) => ({ ...s, [k]: v }));
  const canOverride = ["nurse", "admin", "corporate"].includes(user.role);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await create({
        sessionId, residentId,
        allergyOverrideReason: allergyWarning ? override : undefined,
        order: {
          drug: o.drug, strength: o.strength, dose: o.dose, route: o.route, prn: o.prn,
          times: o.prn ? [] : o.times.split(/[,\s]+/).filter(Boolean),
          prnIndication: o.prn ? o.prnIndication : undefined,
          startDate: o.startDate, stopDate: o.stopDate || undefined, prescriber: o.prescriber,
          instructions: o.instructions || undefined, controlled: o.controlled,
        },
      });
      onDone();
    } catch (x) {
      if (errorCode(x) === "ALLERGY") setAllergyWarning(errorMessage(x)); else setErr(errorMessage(x));
    }
    setBusy(false);
  };

  return (
    <form className="subform no-print" onSubmit={submit}>
      {allergies.length > 0 && <p className="small">Recorded allergies: <span className="allergy">{allergies.join(", ")}</span></p>}
      <div className="grid3">
        <label className="field">Drug<input value={o.drug} onChange={(e) => { set("drug", e.target.value); setAllergyWarning(null); }} required /></label>
        <label className="field">Strength<input value={o.strength} onChange={(e) => set("strength", e.target.value)} placeholder="e.g. 5 mg" required /></label>
        <label className="field">Dose<input value={o.dose} onChange={(e) => set("dose", e.target.value)} placeholder="e.g. 1 tab" required /></label>
        <label className="field">Route
          <select value={o.route} onChange={(e) => set("route", e.target.value)}>
            {["PO", "SL", "Topical", "Inhaled", "SubQ", "IM", "Eye drops", "Ear drops", "PR"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className="field">Prescriber<input value={o.prescriber} onChange={(e) => set("prescriber", e.target.value)} required /></label>
        <label className="check"><input type="checkbox" checked={o.controlled} onChange={(e) => set("controlled", e.target.checked)} /> Controlled substance (needs a witness)</label>
      </div>
      <label className="check"><input type="checkbox" checked={o.prn} onChange={(e) => set("prn", e.target.checked)} /> PRN (as needed)</label>
      <div className="grid3">
        {o.prn
          ? <label className="field">What it's for<input value={o.prnIndication} onChange={(e) => set("prnIndication", e.target.value)} placeholder="e.g. pain 4/10 or higher" required /></label>
          : <label className="field">Times (24-hour, comma-separated)<input value={o.times} onChange={(e) => set("times", e.target.value)} placeholder="08:00, 20:00" required /></label>}
        <label className="field">Start date<input type="date" value={o.startDate} onChange={(e) => set("startDate", e.target.value)} required /></label>
        <label className="field">Stop date (optional)<input type="date" value={o.stopDate} onChange={(e) => set("stopDate", e.target.value)} /></label>
      </div>
      <label className="field">Instructions (optional)<input value={o.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="e.g. with food" /></label>
      {allergyWarning && (
        <div className="banner alert" role="alert">
          <p><strong>{allergyWarning}</strong></p>
          {canOverride
            ? <label className="field">Override reason (at least 10 characters)<textarea value={override} onChange={(e) => setOverride(e.target.value)} rows={2} required /></label>
            : <p>Ask a nurse or administrator to review this order.</p>}
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row">
        <button className={`btn ${allergyWarning ? "danger" : "primary"}`} disabled={busy || (!!allergyWarning && (!canOverride || override.trim().length < 10))}>
          {allergyWarning ? "Override and save order" : "Save order"}
        </button>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
