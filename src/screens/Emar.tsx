import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorCode, errorMessage } from "../lib/errors";
import { go, href } from "../lib/route";
import { useSession } from "../lib/session";

// Same thresholds as the server (convex/lib/config.ts). The server decides; these only keep the screen current between updates.
const LATE_AFTER_MS = 60 * 60_000;
const MISSED_AFTER_MS = 4 * 60 * 60_000;
const EARLY_LIMIT_MS = 60 * 60_000;

type Shift = "day" | "evening" | "night";
const SHIFT_LABEL: Record<Shift, string> = { day: "Day (6a-2p)", evening: "Evening (2p-10p)", night: "Night (10p-6a)" };
type DoseStatus = "due" | "late" | "missed" | "given" | "refused" | "held";
const STATUS_LABEL: Record<DoseStatus, string> = { due: "Due", late: "Late", missed: "Missed", given: "Given", refused: "Refused", held: "Held" };

// Shifts and times are the community's local time, whatever clock the device is set to.
const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
function localDateHour(ms: number, tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(ms).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
function currentShift(tz: string, now = Date.now()): { date: string; shift: Shift } {
  const { date, hour } = localDateHour(now, tz);
  if (hour >= 6 && hour < 14) return { date, shift: "day" };
  if (hour >= 14 && hour < 22) return { date, shift: "evening" };
  // Before 6am belongs to the night shift that started yesterday.
  return { date: hour < 6 ? localDateHour(now - 24 * 3600_000, tz).date : date, shift: "night" };
}
function previousShift(date: string, shift: Shift): { date: string; shift: Shift } {
  if (shift === "evening") return { date, shift: "day" };
  if (shift === "night") return { date, shift: "evening" };
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  return { date: d.toISOString().slice(0, 10), shift: "night" };
}
const fmtTime = (ms: number, tz: string) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tz });

function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return now;
}

type Dose = {
  orderId: Id<"medOrders">; slot: string; time: string; dueAt: number; status: DoseStatus; drug: string; strength: string; dose: string; route: string;
  controlled: boolean; instructions: string | null; canRecordNow: boolean;
  recorded: { at: number; by: string; reason: string | null; witness: string | null } | null;
};
type Prn = { orderId: Id<"medOrders">; drug: string; strength: string; dose: string; route: string; indication: string; controlled: boolean };
type FollowUp = { adminId: Id<"medAdmins">; drug: string; givenAt: number; dueBy: number; overdue: boolean };
type Row = { residentId: Id<"residents">; name: string; room: string; allergies: string[]; nkda: boolean; doses: Dose[]; prn: Prn[]; followUps: FollowUp[] };

type Recording =
  | { kind: "dose"; row: Row; dose: Dose; status: "given" | "refused" | "held" }
  | { kind: "prn"; row: Row; prn: Prn }
  | { kind: "followUp"; row: Row; f: FollowUp };

export function MedPassScreen() {
  const { sessionId, user } = useSession();
  // Corporate staff aren't tied to one community, so they choose which med pass to look at.
  const communities = useQuery(api.staff.communities, user.role === "corporate" ? { sessionId } : "skip");
  const [communityId, setCommunityId] = useState<Id<"communities"> | null>(null);
  const cid = user.role === "corporate" ? communityId ?? communities?.[0]?._id ?? null : undefined;
  // null = follow the current shift. The community's time zone arrives with the first answer.
  const [pick, setPick] = useState<{ date: string; shift: Shift } | null>(null);
  const [tz, setTz] = useState(browserTz);
  const { date, shift } = pick ?? currentShift(tz);
  const [filter, setFilter] = useState("");
  const data = useQuery(api.meds.medPass, cid === null ? "skip" : { sessionId, date, shift, communityId: cid });
  // Following the current shift: flag doses from the shift before that are still open (late, not yet missed).
  const prev = pick === null ? previousShift(date, shift) : null;
  const prevData = useQuery(api.meds.medPass, prev && cid !== null ? { sessionId, ...prev, communityId: cid } : "skip");
  const prevOpen = prevData ? prevData.totals.due + prevData.totals.late : 0;
  useEffect(() => { if (data?.timezone && data.timezone !== tz) setTz(data.timezone); }, [data?.timezone, tz]);
  const now = useNow();
  const [recording, setRecording] = useState<Recording | null>(null);

  // A dose's status as of now. Recorded doses keep the server's status; open ones age on the client clock.
  const live = (d: Dose): DoseStatus => d.recorded ? d.status : now >= d.dueAt + MISSED_AFTER_MS ? "missed" : now > d.dueAt + LATE_AFTER_MS ? "late" : "due";
  const rows: Row[] = (data?.rows ?? []).filter((r: Row) => !filter || `${r.name} ${r.room}`.toLowerCase().includes(filter.toLowerCase()));
  const all = rows.flatMap((r) => r.doses);
  const count = (s: DoseStatus) => all.filter((d) => live(d) === s).length;
  const overdueFollowUps = rows.flatMap((r) => r.followUps).filter((f) => now > f.dueBy).length;

  return (
    <section>
      <div className="page-head">
        <h1>Med pass{data ? ` · ${data.community}` : ""}</h1>
      </div>
      <div className="toolbar">
        {user.role === "corporate" && (
          <label className="field inline">Community
            <select value={cid ?? ""} onChange={(e) => setCommunityId(e.target.value as Id<"communities">)}>
              {(communities ?? []).map((c: { _id: Id<"communities">; name: string }) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label className="field inline">Date<input type="date" value={date} onChange={(e) => setPick({ date: e.target.value, shift })} /></label>
        <label className="field inline">Shift
          <select value={shift} onChange={(e) => setPick({ date, shift: e.target.value as Shift })}>
            {(Object.keys(SHIFT_LABEL) as Shift[]).map((s) => <option key={s} value={s}>{SHIFT_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="field inline">Find<input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name or room" /></label>
        <button className="btn" onClick={() => setPick(null)}>Current shift</button>
      </div>

      {prev && prevOpen > 0 && (
        <div className="banner notice open-doses" role="status">
          <span>{prevOpen} {prevOpen === 1 ? "dose" : "doses"} from the {SHIFT_LABEL[prev.shift].split(" ")[0].toLowerCase()} shift {prevOpen === 1 ? "is" : "are"} still open.</span>
          <button className="btn small" onClick={() => setPick(prev)}>Show them</button>
        </div>
      )}
      {cid === null ? <p className="muted">{communities?.length === 0 ? "No communities yet." : "Loading…"}</p> : data === undefined ? <p className="muted">Loading…</p> : (
        <>
          <div className="totals" aria-label="Shift totals">
            <Stat label="Due" n={count("due")} />
            <Stat label="Late" n={count("late")} tone={count("late") ? "warn" : undefined} />
            <Stat label="Missed" n={count("missed")} tone={count("missed") ? "alert" : undefined} />
            <Stat label="Given" n={count("given")} />
            <Stat label="Refused / held" n={count("refused") + count("held")} />
            <Stat label="PRN follow-ups overdue" n={overdueFollowUps} tone={overdueFollowUps ? "alert" : undefined} />
          </div>
          {rows.length === 0 && <p className="muted">Nothing scheduled for this shift.</p>}
          {rows.map((r) => (
            <article key={r.residentId} className="card mp-resident">
              <header className="mp-head">
                <div>
                  <h2><a href={href("residents", r.residentId)}>{r.name}</a> <span className="muted">Room {r.room}</span></h2>
                  <div>{r.nkda ? <span className="muted">NKDA</span> : r.allergies.length ? <span className="allergy">Allergies: {r.allergies.join(", ")}</span> : <span className="warn-text">Allergies not recorded</span>}</div>
                </div>
                <a className="btn small" href={href("mar", r.residentId, date.slice(0, 7))}>MAR</a>
              </header>

              {r.followUps.map((f) => (
                <div key={f.adminId} className={`followup ${now > f.dueBy ? "overdue" : ""}`}>
                  <span>PRN {f.drug} given {fmtTime(f.givenAt, tz)}. Follow-up {now > f.dueBy ? "overdue since" : "due by"} {fmtTime(f.dueBy, tz)}.</span>
                  <button className="btn small" onClick={() => setRecording({ kind: "followUp", row: r, f })}>Record follow-up</button>
                </div>
              ))}

              {r.doses.length > 0 && (
                <table className="table doses">
                  <thead><tr><th>Time</th><th>Medication</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {r.doses.map((d) => {
                      const s = live(d);
                      const canRecord = !d.recorded && now >= d.dueAt - EARLY_LIMIT_MS;
                      return (
                        <tr key={d.slot + d.orderId}>
                          <td>{fmtTime(d.dueAt, tz)}</td>
                          <td>
                            <strong>{d.drug} {d.strength}</strong> {d.dose} {d.route}
                            {d.controlled && <span className="tag">Controlled</span>}
                            {d.instructions && <div className="muted small">{d.instructions}</div>}
                          </td>
                          <td>
                            <span className={`pill ${s}`}>{STATUS_LABEL[s]}</span>
                            {d.recorded && <div className="muted small">{d.recorded.by}, {fmtTime(d.recorded.at, tz)}{d.recorded.witness ? `, witness ${d.recorded.witness}` : ""}{d.recorded.reason ? `: ${d.recorded.reason}` : ""}</div>}
                          </td>
                          <td className="actions">
                            {canRecord ? (
                              <>
                                <button className="btn primary small" onClick={() => setRecording({ kind: "dose", row: r, dose: d, status: "given" })}>Given</button>
                                <button className="btn small" onClick={() => setRecording({ kind: "dose", row: r, dose: d, status: "refused" })}>Refused</button>
                                <button className="btn small" onClick={() => setRecording({ kind: "dose", row: r, dose: d, status: "held" })}>Held</button>
                              </>
                            ) : !d.recorded && <span className="muted small">Opens {fmtTime(d.dueAt - EARLY_LIMIT_MS, tz)}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {r.prn.length > 0 && (
                <div className="prn">
                  <h3>As needed (PRN)</h3>
                  <ul className="plain">
                    {r.prn.map((p) => (
                      <li key={p.orderId} className="prn-row">
                        <span><strong>{p.drug} {p.strength}</strong> {p.dose} {p.route} · for {p.indication}{p.controlled && <span className="tag">Controlled</span>}</span>
                        <button className="btn small" onClick={() => setRecording({ kind: "prn", row: r, prn: p })}>Give PRN</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </>
      )}
      {recording && <RecordDialog rec={recording} onClose={() => setRecording(null)} />}
    </section>
  );
}

function Stat({ label, n, tone }: { label: string; n: number; tone?: "warn" | "alert" }) {
  return <div className={`stat ${tone ?? ""}`}><div className="n">{n}</div><div className="label">{label}</div></div>;
}

function RecordDialog({ rec, onClose }: { rec: Recording; onClose: () => void }) {
  const { sessionId } = useSession();
  const recordDose = useMutation(api.meds.recordDose);
  const recordPrn = useMutation(api.meds.recordPrn);
  const followUp = useMutation(api.meds.recordPrnFollowUp);
  const needsWitness = (rec.kind === "dose" && rec.status === "given" && rec.dose.controlled) || (rec.kind === "prn" && rec.prn.controlled);
  const witnesses = useQuery(api.meds.witnesses, needsWitness ? { sessionId, residentId: rec.row.residentId } : "skip");
  const [text, setText] = useState("");
  const [witnessUserId, setWitness] = useState("");
  const [witnessPin, setWitnessPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const title = rec.kind === "dose" ? `${STATUS_LABEL[rec.status]}: ${rec.dose.drug} ${rec.dose.strength}`
    : rec.kind === "prn" ? `Give PRN: ${rec.prn.drug} ${rec.prn.strength}` : `Follow-up: ${rec.f.drug}`;
  const textLabel = rec.kind === "dose" ? (rec.status === "given" ? "Note (optional)" : `Why was it ${rec.status}?`)
    : rec.kind === "prn" ? "Why is it needed now?" : "How well did it work?";
  const textRequired = !(rec.kind === "dose" && rec.status === "given");
  const witness = needsWitness ? { witnessUserId: (witnessUserId || undefined) as Id<"users"> | undefined, witnessPin: witnessPin || undefined } : {};

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (rec.kind === "dose") await recordDose({ sessionId, orderId: rec.dose.orderId, slot: rec.dose.slot, status: rec.status, reason: text || undefined, ...witness });
      else if (rec.kind === "prn") await recordPrn({ sessionId, orderId: rec.prn.orderId, prnReason: text, ...witness });
      else await followUp({ sessionId, adminId: rec.f.adminId, note: text });
      onClose();
    } catch (x) {
      const c = errorCode(x);
      setErr(c === "WITNESS_PIN" ? "The witness PIN didn't match. Ask them to enter it again." : errorMessage(x));
      if (c === "WITNESS_PIN") setWitnessPin("");
    }
    setBusy(false);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rec-title">
      <form className="card modal" onSubmit={submit}>
        <h2 id="rec-title">{title}</h2>
        <p className="muted">{rec.row.name} · Room {rec.row.room}</p>
        {!rec.row.nkda && rec.row.allergies.length > 0 && rec.kind !== "followUp" && <p className="allergy">Allergies: {rec.row.allergies.join(", ")}</p>}
        <label className="field">{textLabel}<textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} required={textRequired} autoFocus /></label>
        {needsWitness && (
          <fieldset>
            <legend>Controlled substance witness</legend>
            <p className="small muted">A second staff member watches and enters their own PIN.</p>
            <label className="field">Witness
              <select value={witnessUserId} onChange={(e) => setWitness(e.target.value)} required>
                <option value="">Choose…</option>
                {(witnesses ?? []).map((w: { _id: string; name: string }) => <option key={w._id} value={w._id}>{w.name}</option>)}
              </select>
            </label>
            <label className="field">Witness PIN<input type="password" inputMode="numeric" value={witnessPin} onChange={(e) => setWitnessPin(e.target.value.replace(/\D/g, "").slice(0, 4))} autoComplete="off" required /></label>
          </fieldset>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="row">
          <button className="btn primary" disabled={busy}>Save</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

// ---------------- Monthly MAR ----------------

type MarLine = { orderId: string; label: string; time: string; controlled: boolean; cells: Record<string, string | string[]> };

export function MarScreen({ residentId, month }: { residentId: Id<"residents">; month: string }) {
  const { sessionId } = useSession();
  const open = useMutation(api.residents.open);
  const [opened, setOpened] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    open({ sessionId, residentId, section: "monthly MAR" }).then(() => setOpened(true), (e) => {
      setErr(errorCode(e) === "NEEDS_BREAK_GLASS" ? "You need emergency access to see this resident's MAR. Open their record first." : errorMessage(e));
    });
  }, [open, sessionId, residentId]);
  if (err) return <div className="card notice" role="alert"><p>{err}</p><a href={href("residents", residentId)}>Go to record</a></div>;
  if (!opened) return <p className="muted">Opening…</p>;
  return <MarGrid residentId={residentId} month={month} />;
}

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

function MarGrid({ residentId, month }: { residentId: Id<"residents">; month: string }) {
  const { sessionId } = useSession();
  const data = useQuery(api.meds.monthlyMar, { sessionId, residentId, month });
  const open = useMutation(api.residents.open);
  if (data === undefined) return <p className="muted">Loading…</p>;
  const days = Array.from({ length: data.days }, (_, i) => String(i + 1).padStart(2, "0"));
  const monthName = new Date(`${month}-15T12:00:00Z`).toLocaleDateString([], { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className="mar">
      <div className="page-head no-print">
        <p><a href={href("residents", residentId)}>← Record</a></p>
        <div className="row">
          <button className="btn" onClick={() => go("mar", residentId, shiftMonth(month, -1))}>← Previous</button>
          <button className="btn" onClick={() => go("mar", residentId, shiftMonth(month, 1))}>Next →</button>
          <button className="btn" onClick={async () => { await open({ sessionId, residentId, purpose: "print", section: `MAR ${month}` }); window.print(); }}>Print</button>
        </div>
      </div>
      <header className="mar-head">
        <h1>Medication Administration Record · {monthName}</h1>
        <p><strong>{data.resident.name}</strong> · Room {data.resident.room} · {data.community}</p>
        <p>Allergies: {data.resident.nkda ? "NKDA" : data.resident.allergies.length ? <span className="allergy">{data.resident.allergies.join(", ")}</span> : "Not recorded"} · Physician: {data.resident.physician ?? "Not recorded"}</p>
      </header>
      {data.lines.length === 0 ? <p className="muted">No orders this month.</p> : (
        <div className="mar-scroll">
          <table className="mar-table">
            <thead><tr><th className="med">Medication</th><th>Time</th>{days.map((d) => <th key={d}>{Number(d)}</th>)}</tr></thead>
            <tbody>
              {data.lines.map((l: MarLine, i: number) => (
                <tr key={`${l.orderId}-${l.time}-${i}`}>
                  <th className="med" scope="row">{l.label}{l.controlled && <span className="tag">C</span>}</th>
                  <td>{l.time}</td>
                  {days.map((d) => {
                    const v = l.cells[d];
                    const text = Array.isArray(v) ? v.join(" / ") : v ?? "";
                    return <td key={d} className={`cell ${text === "M" ? "missed" : text === "R" || text === "H" ? "exception" : ""}`} title={text}>{Array.isArray(v) ? (v.length ? `${v.length}×` : "") : text}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="legend small">Initials = given by that staff member · R refused · H held · M missed · DC discontinued · PRN cells show how many doses (hover for times)</p>
    </section>
  );
}
